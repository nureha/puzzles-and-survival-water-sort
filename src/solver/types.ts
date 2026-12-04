// UITube: displayed top-to-bottom, always exactly 4 cells.
// index 0 = top (pours out first), index 3 = bottom.
// values: "A"–"Z" | "?" (unknown) | "" (empty slot)
export type UIColor = string;
export type UITube = [UIColor, UIColor, UIColor, UIColor];

// InternalTube: bottom-to-top stack. Length 0–4.
// index 0 = bottom, last element = top (next to pour out).
// "?" means unknown color.
export type InternalColor = string;
export type InternalTube = InternalColor[];
export type PuzzleState = InternalTube[];

// 推定解で ? に当てた色。tube / index は「元盤面」の InternalTube 座標を指す。
// 手順を進めてこのセルの色が実際に見えた時点で、元盤面へ埋め戻すために使う。
export type ConfirmedCell = {
  tube: number;
  index: number;
  color: string;
};

export type Move = {
  from: number;
  to: number;
  isSpeculative?: boolean;
  // この手を適用した直後にトップが '?' になる試験管（0 起点）。
  // 1手は from 1本しか減らさないため、露出する試験管は高々1本。
  revealsTube?: number;
  // この手を実行すると色が判明する ? 由来セル（推定解のみ）。
  // 注ぎ出すブロック内の ? 由来セルと、注ぎ先トップの ? 由来セルが対象。
  // 同じセルは最初に判明する手にだけ載る。
  confirms?: ConfirmedCell[];
};

export type RevealHint = {
  tubeIndex: number;
  stepIndex: number;
};

export type SolveResult =
  | { type: 'solved'; moves: Move[] }
  | { type: 'speculative'; moves: Move[] }
  | { type: 'unsolvable'; deep?: boolean }
  | { type: 'partial'; moves: Move[]; revealHints: RevealHint[] };

// 「この盤面から再探索」の余地がある結果か。solved は解けているので対象外。
// 結果パネルの再探索ボタンの表示条件であり、「解く」が再探索へ切り替わる条件でもある。
export function canResearch(result: SolveResult | null): boolean {
  return result !== null && result.type !== 'solved';
}

// UITube (top-to-bottom, length 4) → InternalTube (bottom-to-top stack)
export function uiToInternal(uiTube: UITube): InternalTube {
  return [...uiTube].filter(c => c !== '').reverse();
}

// InternalTube (bottom-to-top stack) → UITube (top-to-bottom, length 4)
export function internalToUI(tube: InternalTube): UITube {
  const topToBottom = [...tube].reverse();
  const padded = [...Array(4 - topToBottom.length).fill(''), ...topToBottom];
  return padded as UITube;
}

// Ensures ? cascades to all cells below the first ? (higher index = lower in tube).
// Example: ["A", "?", "B", ""] → ["A", "?", "?", "?"]
export function normalizeTube(tube: UITube): UITube {
  let questionFound = false;
  return tube.map(cell => {
    if (questionFound) return '?';
    if (cell === '?') { questionFound = true; return '?'; }
    return cell;
  }) as UITube;
}
