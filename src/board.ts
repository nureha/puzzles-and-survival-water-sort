import type { UITube, Move, ConfirmedCell } from './solver/types';
import { uiToInternal, internalToUI } from './solver/types';
import { applyMove } from './solver/bfs';

// スタート状態: 各ボトルが満杯（4マス埋まり、? を含んでよい）か完全に空。
export function isStartState(tubes: UITube[]): boolean {
  return tubes.every(tube => tube.every(c => c === '') || tube.every(c => c !== ''));
}

// 初期状態: スタート状態かつ、空きボトルが1本以上・満杯ボトルが1本以上ある。
// 「解く」時の自動保存は、この形のときだけ行う（途中盤面を誤って保存しないため）。
export function isInitialState(tubes: UITube[]): boolean {
  if (!isStartState(tubes)) return false;
  const empty = tubes.filter(tube => tube.every(c => c === '')).length;
  return empty > 0 && empty < tubes.length;
}

// 判明/訂正を active entry の保存盤面へ反映して返す。
// - newTubes がスタート状態: そのまま丸ごと（判明・訂正どちらも反映）。
// - 途中盤面: 内部 (t,i) で entry の該当セルへ書き戻す。同一セルである確証があるときのみ：
//   - 判明（?→具体色）: entry の該当セルが ? のとき。
//   - 訂正（色→別の色）: entry の該当セルが旧値と一致するとき。
//   いずれも一致しなければスキップ（? セルが移動した speculative 等での誤上書きを防ぐ）。
export function applyRevealToEntry(
  entryTubes: UITube[],
  oldTubes: UITube[],
  newTubes: UITube[],
): UITube[] {
  if (isStartState(newTubes)) return newTubes;

  const entryInt = entryTubes.map(uiToInternal);
  const oldInt = oldTubes.map(uiToInternal);
  const newInt = newTubes.map(uiToInternal);

  for (let t = 0; t < oldInt.length; t++) {
    const oldTube = oldInt[t];
    const newTube = newInt[t];
    const entryTube = entryInt[t];
    if (!oldTube || !newTube || !entryTube) continue;
    for (let i = 0; i < oldTube.length; i++) {
      const nv = newTube[i];
      if (nv === undefined || nv === '?' || nv === '') continue; // 具体色への変更のみ
      if (oldTube[i] === nv) continue; // 変化なし
      if (oldTube[i] === '?') {
        if (entryTube[i] === '?') entryTube[i] = nv; // 判明
      } else if (entryTube[i] === oldTube[i]) {
        entryTube[i] = nv; // 訂正（旧値一致で同一セル確証）
      }
    }
  }
  return entryInt.map(internalToUI);
}

// partial の露出手順で判明した色を、元レイアウト（initialTubes）の同じ内部インデックスへ
// 埋め戻して返す。ステップ戻し（initialTubes からの再生）で判明色が ? に戻るのを防ぐ。
//
// 同一セルであることの根拠: partial の手順は '?' セルを動かさない。isValidMove が
// トップ '?' の試験管を from にも to にも選ばないため、'?' の上に積まれるのは常に既知色で、
// '?' 自身は下から数えた位置（InternalTube のインデックス）を手順中ずっと保つ。
// よって途中盤面の (t, i) と元レイアウトの (t, i) は同じセルを指す。
// speculative の手順は ? 由来のセルが移動するためこの性質が無い。呼び出し側で
// result.type === 'partial' に限定すること。
export function applyRevealToInitial(
  initialTubes: UITube[],
  oldTubes: UITube[],
  newTubes: UITube[],
): UITube[] {
  const initInt = initialTubes.map(uiToInternal);
  const oldInt = oldTubes.map(uiToInternal);
  const newInt = newTubes.map(uiToInternal);

  for (let t = 0; t < initInt.length; t++) {
    const initTube = initInt[t];
    const oldTube = oldInt[t];
    const newTube = newInt[t];
    if (!oldTube || !newTube) continue; // 本数不一致は無視
    for (let i = 0; i < initTube.length; i++) {
      if (initTube[i] !== '?') continue; // 既知色のセルは触らない
      if (oldTube[i] !== '?') continue; // 途中盤面でも '?' だったセルのみ（長さ不足は undefined で弾かれる）
      const nv = newTube[i];
      if (nv === undefined || nv === '?' || nv === '') continue; // 具体色への確定のみ
      initTube[i] = nv;
    }
  }
  return initInt.map(internalToUI);
}

// 推定色を元盤面へ書き込む。対象セルが '?' のときだけ書く（既知色は上書きしない）。
export function applyConfirms(tubes: UITube[], confirms: ConfirmedCell[]): UITube[] {
  const internal = tubes.map(uiToInternal);
  for (const { tube, index, color } of confirms) {
    if (internal[tube]?.[index] === '?') internal[tube][index] = color;
  }
  return internal.map(internalToUI);
}

// applyConfirms を取り消す。現在値が推定色と一致するセルだけ '?' に戻すので、
// ユーザーが手で別の色へ訂正していた場合はその訂正が残る。
export function revertConfirms(tubes: UITube[], confirms: ConfirmedCell[]): UITube[] {
  const internal = tubes.map(uiToInternal);
  for (const { tube, index, color } of confirms) {
    if (internal[tube]?.[index] === color) internal[tube][index] = '?';
  }
  return internal.map(internalToUI);
}

export type CellOrigin = { tube: number; index: number };

// initialTubes から moves を count 手適用した盤面について、各セルが元盤面のどの '?' から
// 来たかを返す（'?' 由来でないセルは null）。手順の途中でユーザーが入力した判明色を、
// 元盤面の正しいセルへ畳み込むために使う。
// 注ぎ枚数は applyMove の実挙動（試験管の長さの差）から求めるので、実装がずれない。
export function traceOrigins(
  initialTubes: UITube[],
  moves: Move[],
  count: number,
): (CellOrigin | null)[][] {
  let state = initialTubes.map(uiToInternal);
  let origins: (CellOrigin | null)[][] = state.map((tube, t) =>
    tube.map((cell, i) => (cell === '?' ? { tube: t, index: i } : null)),
  );

  for (let m = 0; m < count && m < moves.length; m++) {
    const { from, to } = moves[m];
    const before = state[from]?.length ?? 0;
    const next = applyMove(state, from, to);
    const moved = before - (next[from]?.length ?? 0);
    if (moved > 0) {
      const nextOrigins = origins.map(t => [...t]);
      const carried = nextOrigins[from].splice(nextOrigins[from].length - moved, moved);
      nextOrigins[to].push(...carried);
      origins = nextOrigins;
    }
    state = next;
  }
  return origins;
}

// 途中盤面で判明した色（? → 具体色）を、traceOrigins が示す元座標経由で target へ書き戻す。
// target は元盤面でも記憶盤面でもよい（どちらも元座標で索けるため）。
// 書き込むのは target の該当セルが '?' のときだけ。
export function applyRevealAtOrigins(
  target: UITube[],
  origins: (CellOrigin | null)[][],
  oldTubes: UITube[],
  newTubes: UITube[],
): UITube[] {
  const targetInt = target.map(uiToInternal);
  const oldInt = oldTubes.map(uiToInternal);
  const newInt = newTubes.map(uiToInternal);

  for (let t = 0; t < oldInt.length; t++) {
    for (let i = 0; i < oldInt[t].length; i++) {
      if (oldInt[t][i] !== '?') continue; // 判明（?→具体色）のみ
      const nv = newInt[t]?.[i];
      if (nv === undefined || nv === '?' || nv === '') continue;
      const origin = origins[t]?.[i];
      if (!origin) continue;
      if (targetInt[origin.tube]?.[origin.index] === '?') {
        targetInt[origin.tube][origin.index] = nv;
      }
    }
  }
  return targetInt.map(internalToUI);
}
