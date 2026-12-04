import { useState, useRef, useEffect } from 'react';
import { TubeGrid } from './components/TubeGrid';
import { SolutionList } from './components/SolutionList';
import { SimulationPanel } from './components/SimulationPanel';
import { ShapeLegend } from './components/ShapeLegend';
import { useSavedBoard } from './hooks/useSavedBoard';
import { validateTubes, validateColorCounts } from './solver/constraints';
import { applyMove, isValidMove } from './solver/bfs';
import { uiToInternal, internalToUI, normalizeTube, canResearch } from './solver/types';
import { inferUnknowns } from './solver/infer';
import { formatTubes } from './report/formatBoard';
import { detectReveal } from './reveal';
import {
  applyRevealToEntry,
  applyRevealToInitial,
  applyRevealAtOrigins,
  applyConfirms,
  revertConfirms,
  traceOrigins,
  isStartState,
  isInitialState,
} from './board';
import type { UITube, SolveResult, Move } from './solver/types';
import type { WorkerOutMessage } from './solver/solver.worker';
import type { DeepWorkerOutMessage } from './solver/deep-solver.worker';
import './App.css';

function makeEmptyTubes(count: number): UITube[] {
  return Array.from({ length: count }, () => ['', '', '', ''] as UITube);
}

// 入力されていない下側のセルを '?' で埋める。
// 盤面は下詰め（UITube の index 3 が底）なので、底側が空のままの試験管は
// 「見えていない液体がある」入力途中の状態を意味する。空の試験管には触れない。
function autoFillUnknown(tubes: UITube[]): UITube[] {
  return tubes.map(tube => {
    if (!tube.some(c => c !== '')) return tube;
    const result = [...tube] as UITube;
    for (let i = 3; i >= 0; i--) {
      if (result[i] === '') result[i] = '?';
      else break;
    }
    return normalizeTube(result);
  });
}

// board を起点に moves を順に適用したとき、すべての手が合法かどうか。
function movesRemainValid(board: UITube[], moves: Move[]): boolean {
  let state = board.map(uiToInternal);
  for (const move of moves) {
    if (!isValidMove(state, move.from, move.to)) return false;
    state = applyMove(state, move.from, move.to);
  }
  return true;
}

function App() {
  const [tubeCount, setTubeCount] = useState(3);
  const [tubes, setTubes] = useState<UITube[]>(makeEmptyTubes(3));
  const [initialTubes, setInitialTubes] = useState<UITube[] | null>(null);
  const [result, setResult] = useState<SolveResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [completedCount, setCompletedCount] = useState(0);
  const [solving, setSolving] = useState(false);
  const [solverStates, setSolverStates] = useState(0);
  const [deepMode, setDeepMode] = useState(false);
  const [deepSolving, setDeepSolving] = useState(false);
  const [deepThreshold, setDeepThreshold] = useState(0);
  const [fromMidProcedure, setFromMidProcedure] = useState(false);
  const [mode, setMode] = useState<'solver' | 'simulation'>('solver');
  const [simHistory, setSimHistory] = useState<UITube[][]>([]);
  const [copied, setCopied] = useState(false);
  const workerRef = useRef<Worker | null>(null);
  const deepWorkerRef = useRef<Worker | null>(null);
  const resultPanelRef = useRef<HTMLDivElement>(null);
  const { savedBoard, saveBoard } = useSavedBoard();

  useEffect(() => {
    return () => {
      workerRef.current?.terminate();
      deepWorkerRef.current?.terminate();
    };
  }, []);

  useEffect(() => {
    if ((solving || deepSolving) && window.innerWidth <= 600) {
      resultPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [solving, deepSolving]);

  const resetProgress = () => {
    setCompletedCount(0);
    setInitialTubes(null);
    setFromMidProcedure(false);
  };

  const handleTubeCountChange = (delta: number) => {
    const next = Math.max(2, Math.min(20, tubeCount + delta));
    setTubeCount(next);
    setTubes(prev => {
      if (next > prev.length) return [...prev, ...makeEmptyTubes(next - prev.length)];
      return prev.slice(0, next);
    });
    setResult(null);
    setError(null);
    resetProgress();
  };

  const handleTubesChange = (newTubes: UITube[]) => {
    setError(validateColorCounts(newTubes));

    // speculative の途中盤面では ? 由来セルが移動しているため、単純な座標比較では
    // 書き戻せない。traceOrigins で各セルの元座標を引いてから反映する。
    const specOrigins =
      result?.type === 'speculative' && initialTubes && !isStartState(newTubes)
        ? traceOrigins(initialTubes, result.moves, completedCount)
        : null;

    // 保存盤面があれば、判明/訂正をそこへ自動反映（再探索・ステップ送りとは独立）。
    if (savedBoard) {
      const updated = specOrigins
        ? applyRevealAtOrigins(savedBoard.tubes, specOrigins, tubes, newTubes)
        : applyRevealToEntry(savedBoard.tubes, tubes, newTubes);
      if (JSON.stringify(updated) !== JSON.stringify(savedBoard.tubes)) {
        saveBoard(updated);
      }
    }

    // reveal（? を具体色へ確定入力）なら、解・進捗を消さず盤面へ反映するだけ。
    // 推測が当たっていれば継続、外れていれば「この盤面から再探索」でリカバリする。
    // partial の手順は '?' セルを動かさないので、判明色は initialTubes の同じ内部
    // インデックスへ埋め戻せる（applyRevealToInitial のコメント参照）。埋め戻さないと
    // ステップ戻しで initialTubes から再生した瞬間、入力済みの判明色がすべて ? に戻る。
    if (result && detectReveal(tubes, newTubes)) {
      // speculative も元座標が分かるので元レイアウトへ畳み込める。畳み込んでおかないと、
      // ステップ送り（initialTubes からの再生）で手入力した判明色が消えてしまう。
      if (result.type === 'speculative' && specOrigins && initialTubes) {
        const folded = applyRevealAtOrigins(initialTubes, specOrigins, tubes, newTubes);
        if (movesRemainValid(folded, result.moves)) setInitialTubes(folded);
      }
      if (result.type === 'partial' && initialTubes) {
        const folded = applyRevealToInitial(initialTubes, tubes, newTubes);
        // '?' が具体色に変わると注ぎ出すブロックが伸び、手順が成立しなくなることがある
        // （例: ['?','A'] → ['A','A'] で1マスしか空きの無い先へ2マス注ぐ）。
        // 成立するときだけ採用し、駄目なら従来どおり ? のまま残す（再探索で立て直す）。
        if (movesRemainValid(folded, result.moves)) setInitialTubes(folded);
      }
      setTubes(newTubes);
      return;
    }

    // Compute new initial state (? propagation: map edits from mid-solution back to initial).
    // Diff must be done at the InternalTube (bottom-to-top) level, not UITube level.
    // After moves, the ? may sit at a different UITube index than in initialTubes because
    // cells that were originally above it have been moved away — but its InternalTube index
    // is invariant (the solver never moves ? cells).
    const updatedInitial: UITube[] = (completedCount > 0 && initialTubes)
      ? (() => {
          const initInternal = initialTubes.map(uiToInternal);
          const midInternal  = tubes.map(uiToInternal);
          const newInternal  = newTubes.map(uiToInternal);
          return initInternal.map((initTube, ti) =>
            internalToUI(initTube.map((cell, li) => {
              const prev = midInternal[ti]?.[li];
              const next = newInternal[ti]?.[li];
              return (prev !== undefined && next !== undefined && prev !== next) ? next : cell;
            }))
          );
        })()
      : newTubes;

    // If a solution exists, check whether all its moves are still valid from the new initial state.
    // If so, preserve the result and replay to the current progress position.
    if (result && 'moves' in result && movesRemainValid(updatedInitial, result.moves)) {
      let midState = updatedInitial.map(uiToInternal);
      for (let i = 0; i < completedCount; i++) {
        midState = applyMove(midState, result.moves[i].from, result.moves[i].to);
      }
      setInitialTubes(updatedInitial);
      setTubes(midState.map(internalToUI));
      return;
    }

    // Default: clear result and reset to the new initial state
    setResult(null);
    setCompletedCount(0);
    setTubes(updatedInitial);
    setInitialTubes(null);
  };

  const runSolve = (board: UITube[], isResearch: boolean) => {
    const validationError = validateTubes(board);
    if (validationError) {
      setError(validationError);
      setResult(null);
      return;
    }
    setError(null);
    setResult(null);
    setCompletedCount(0);
    setInitialTubes(board);
    // 解なし時の文面を「手順の途中から探したが駄目だった」に切り替えるためのフラグ。
    // 1手も進めていなければ探索対象は入力した盤面そのものなので通常の文面を出す
    // （解なし → 深い探索モードをオン → もう一度「解く」の流れがここに当たる）。
    setFromMidProcedure(isResearch && completedCount > 0);

    // 初期状態（空き1本以上＋他は満杯）から解き始めるときだけ、その盤面を記憶しておく。
    // 「最初からやり直す」の戻り先になり、手順中に判明した色もここへ書き戻される。
    // 再探索は途中盤面が起点なので保存しない。
    if (!isResearch && isInitialState(board)) saveBoard(board);

    if (deepMode) {
      workerRef.current?.terminate();
      deepWorkerRef.current?.terminate();
      setDeepSolving(true);
      setDeepThreshold(0);

      const deepWorker = new Worker(
        new URL('./solver/deep-solver.worker.ts', import.meta.url),
        { type: 'module' },
      );
      deepWorkerRef.current = deepWorker;

      deepWorker.onmessage = (e: MessageEvent<DeepWorkerOutMessage>) => {
        const msg = e.data;
        if (msg.type === 'progress') {
          setDeepThreshold(msg.threshold);
        } else {
          setDeepSolving(false);
          setResult(msg.moves ? { type: 'solved', moves: msg.moves } : { type: 'unsolvable', deep: true });
          deepWorker.terminate();
        }
      };
      deepWorker.onerror = () => {
        setDeepSolving(false);
        setResult({ type: 'unsolvable', deep: true });
        deepWorker.terminate();
      };
      deepWorker.postMessage(board);
      return;
    }

    setSolving(true);
    setSolverStates(0);
    workerRef.current?.terminate();
    const worker = new Worker(
      new URL('./solver/solver.worker.ts', import.meta.url),
      { type: 'module' },
    );
    workerRef.current = worker;

    worker.onmessage = (e: MessageEvent<WorkerOutMessage>) => {
      const msg = e.data;
      if (msg.type === 'progress') {
        setSolverStates(msg.states);
      } else {
        setResult(msg.result);
        setSolving(false);
        worker.terminate();
      }
    };

    worker.onerror = () => {
      setError('内部エラーが発生しました');
      setSolving(false);
      worker.terminate();
    };

    worker.postMessage(board);
  };

  const handleSolve = () => {
    // 「この盤面から再探索」が出ている状態なら、そのボタンと同じ動作にする。
    // 途中盤面を補完で書き換えたり、記憶盤面を上書きしたりしない。
    if (canResearch(result)) {
      runSolve(tubes, true);
      return;
    }
    // 入力の省略を補ってから解く: 底側が未入力の試験管は ? で埋め、
    // 一意に決まる ? は具体色へ推定する。補完後の盤面がそのまま保存対象になる。
    const board = inferUnknowns(autoFillUnknown(tubes));
    setTubes(board);
    runSolve(board, false);
  };

  const handleStepToggle = (index: number) => {
    if (!result || !('moves' in result) || !initialTubes) return;
    const moves = result.moves;
    const forward = index === completedCount;
    if (!forward && index !== completedCount - 1) return;

    // 推定手を実行した＝その推定が当たっていたということなので、? を推定色へ置き換える。
    // チェックを外したら元の ? に戻す（手で別の色に訂正していた場合はそちらを残す）。
    const confirms = moves[index].confirms ?? [];
    const nextInitial = forward
      ? applyConfirms(initialTubes, confirms)
      : revertConfirms(initialTubes, confirms);

    if (confirms.length > 0) {
      setInitialTubes(nextInitial);
      if (savedBoard) {
        saveBoard(
          forward
            ? applyConfirms(savedBoard.tubes, confirms)
            : revertConfirms(savedBoard.tubes, confirms),
        );
      }
    }

    // 確定済みの色を反映した元盤面から再生し直す。現在盤面に1手足す方式だと、
    // 確定・取り消しで変わったセルが盤面に乗らない。
    const replayTo = forward ? index + 1 : index;
    let state = nextInitial.map(uiToInternal);
    for (let i = 0; i < replayTo; i++) {
      state = applyMove(state, moves[i].from, moves[i].to);
    }
    setTubes(state.map(internalToUI));
    setCompletedCount(replayTo);
  };

  const handleRestart = () => {
    if (!savedBoard) return;
    setTubeCount(savedBoard.tubes.length);
    setTubes(savedBoard.tubes);
    setResult(null);
    setError(null);
    resetProgress();
  };

  const handleReset = () => {
    if (initialTubes) setTubes(initialTubes);
    setCompletedCount(0);
  };

  const handleClear = () => {
    const hasContent = tubes.some(tube => tube.some(c => c !== ''));
    if (hasContent && !window.confirm('盤面をクリアしますか？現在の入力は失われます。')) return;
    setTubes(makeEmptyTubes(tubeCount));
    setResult(null);
    setError(null);
    setCompletedCount(0);
    setInitialTubes(null);
    setFromMidProcedure(false);
    setSimHistory([]);
  };

  const handleModeChange = (next: 'solver' | 'simulation') => {
    // シミュレーションへ切り替える瞬間が「入力を終えて操作に移る」契機なので、
    // ソルバーの「解く」と同じ補完をここでも走らせる。補完しないまま操作に入ると、
    // 未入力の下側セルが空のままになり、有効手が実際のゲームとずれる。
    if (next === 'simulation') {
      setTubes(inferUnknowns(autoFillUnknown(tubes)));
    }
    setMode(next);
    setSimHistory([]);
  };

  const handleSimMove = (from: number, to: number) => {
    setSimHistory(h => [...h, tubes]);
    setTubes(prev => {
      const next = prev.map(uiToInternal);
      return applyMove(next, from, to).map(internalToUI);
    });
  };

  const handleSimUndo = () => {
    setSimHistory(h => {
      const prev = h[h.length - 1];
      setTubes(prev);
      return h.slice(0, -1);
    });
  };

  const handleSimReset = () => {
    setTubes(simHistory[0]);
    setSimHistory([]);
  };


  const handleCopyState = () => {
    const lines: string[] = [];

    if (initialTubes) {
      lines.push(`初期盤面: ${formatTubes(initialTubes)}`);
      lines.push(`現在の盤面: ${formatTubes(tubes)}`);
    } else {
      lines.push(`盤面: ${formatTubes(tubes)}`);
    }

    if (result && 'moves' in result) {
      const movesStr = result.moves
        .map((m, i) => {
          const label = `${m.from + 1}→${m.to + 1}${m.isSpeculative ? '(推定)' : ''}`;
          return i === completedCount - 1 ? `[${label}]` : label;
        })
        .join(', ');
      const type = result.type === 'speculative' ? '推定' : result.type === 'partial' ? '部分' : '確定';
      lines.push(`手順(${type}, ${completedCount}/${result.moves.length}完了): ${movesStr}`);
    }

    navigator.clipboard.writeText(lines.join('\n')).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };

  return (
    <div className="app">
      <div className="app-top-row">
        <h1>Water Sort Solver</h1>
        <div className="mode-toggle">
          <button
            className={`mode-btn${mode === 'solver' ? ' active' : ''}`}
            onClick={() => handleModeChange('solver')}
          >
            ソルバー
          </button>
          <button
            className={`mode-btn${mode === 'simulation' ? ' active' : ''}`}
            onClick={() => handleModeChange('simulation')}
          >
            シミュレーション
          </button>
        </div>
      </div>
      <div className="panels">
        <div className="panel">
          <div className="tube-count-row">
            <label>本数:</label>
            <button onClick={() => handleTubeCountChange(-1)} disabled={tubeCount <= 2}>−</button>
            <span className="tube-count-value">{tubeCount}</span>
            <button onClick={() => handleTubeCountChange(1)} disabled={tubeCount >= 20}>+</button>
            <a
              className="help-link"
              href="https://github.com/nureha/puzzles-and-survival-water-sort#readme"
              target="_blank"
              rel="noopener noreferrer"
            >
              使い方はこちら
            </a>
          </div>
          <ShapeLegend />
          <hr className="legend-divider" />
          <div className="tube-grid-scroll">
            <TubeGrid tubes={tubes} onChange={handleTubesChange} />
          </div>
          {error && <p className="error">{error}</p>}
          {mode === 'solver' ? (
            <>
              <label className="deep-mode-label">
                <input
                  type="checkbox"
                  checked={deepMode}
                  onChange={e => setDeepMode(e.target.checked)}
                />
                深い探索モード（最大120秒）
              </label>
              <div className="action-row">
                <button className="solve-btn" onClick={handleSolve} disabled={solving || deepSolving}>
                  {solving || deepSolving ? '解いています...' : '解く'}
                </button>
                <button className="save-load-btn" onClick={handleRestart} disabled={!savedBoard}>
                  最初からやり直す
                </button>
                {window.location.hostname === 'localhost' && (
                  <button className="save-load-btn" onClick={handleCopyState}>
                    {copied ? 'コピーしました' : '状態をコピー'}
                  </button>
                )}
                <button className="save-load-btn" onClick={handleClear}>
                  クリア
                </button>
              </div>
            </>
          ) : (
            <div className="action-row">
              <button className="save-load-btn" onClick={handleClear}>
                クリア
              </button>
            </div>
          )}
        </div>
        <div className="panel" ref={resultPanelRef}>
          {mode === 'simulation' ? (
            <SimulationPanel
              tubes={tubes}
              moveCount={simHistory.length}
              canUndo={simHistory.length > 0}
              onMove={handleSimMove}
              onUndo={handleSimUndo}
              onReset={handleSimReset}
            />
          ) : solving ? (
            <div className="solving">
              <div className="progress-bar" />
              <p className="solving-label">
                探索中{solverStates > 0 ? `（${solverStates.toLocaleString()} 状態）` : ''}
              </p>
            </div>
          ) : deepSolving ? (
            <div className="solving">
              <div className="progress-bar" />
              <p className="solving-label">
                深く探索中...{deepThreshold > 0 ? `（深さ閾値: ${deepThreshold}）` : ''}
              </p>
            </div>
          ) : (
            <SolutionList
              result={result}
              completedCount={completedCount}
              boardTubes={initialTubes ?? tubes}
              onStepToggle={handleStepToggle}
              onReset={handleReset}
              onResearch={() => runSolve(tubes, true)}
              fromMidProcedure={fromMidProcedure}
            />
          )}
        </div>
      </div>
    </div>
  );
}

export default App;
