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

// initialTubes から moves を count 手適用した盤面について、各セルが元盤面のどの位置から
// 来たかを返す。手順の途中でユーザーが入力・訂正した色を、元盤面の正しいセルへ
// 畳み込むために使う。手を進めた後は途中盤面の (t, i) と元盤面の (t, i) が
// 同じセルとは限らないので、この対応付けが要る。
// 注ぎ枚数は applyMove の実挙動（試験管の長さの差）から求めるので、実装がずれない。
export function traceOrigins(
  initialTubes: UITube[],
  moves: Move[],
  count: number,
): (CellOrigin | null)[][] {
  let state = initialTubes.map(uiToInternal);
  let origins: (CellOrigin | null)[][] = state.map((tube, t) =>
    tube.map((_cell, i) => ({ tube: t, index: i })),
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

// 途中盤面での編集を、traceOrigins が示す元座標経由で target へ書き戻す。
// target は元盤面でも記憶盤面でもよい（どちらも元座標で索けるため）。
// - 判明（? → 具体色）: target の該当セルが '?' のとき書く。
// - 訂正（具体色 → 別の具体色）: target の該当セルが旧値と一致するとき書く。
// いずれも一致しなければスキップし、関係のないセルを書き潰さないようにする。
export function applyEditsAtOrigins(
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
      const nv = newInt[t]?.[i];
      if (nv === undefined || nv === '?' || nv === '') continue; // 具体色への変更のみ
      const ov = oldInt[t][i];
      if (ov === nv) continue; // 変化なし
      const origin = origins[t]?.[i];
      if (!origin) continue;
      const current = targetInt[origin.tube]?.[origin.index];
      if (ov === '?' ? current === '?' : current === ov) {
        targetInt[origin.tube][origin.index] = nv;
      }
    }
  }
  return targetInt.map(internalToUI);
}
