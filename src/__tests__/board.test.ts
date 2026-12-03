import { describe, test, expect } from 'vitest';
import {
  isStartState,
  isInitialState,
  applyConfirms,
  revertConfirms,
  traceOrigins,
  applyRevealAtOrigins,
  applyRevealToEntry,
  applyRevealToInitial,
} from '../board';
import type { UITube } from '../solver/types';

describe('isStartState', () => {
  test('満杯と空のみは true（? を含む満杯も可）', () => {
    expect(isStartState([['A', 'A', 'A', 'A'], ['', '', '', ''], ['B', '?', '?', '?']])).toBe(true);
  });
  test('半端なボトルがあると false', () => {
    expect(isStartState([['A', 'B', '', '']])).toBe(false);
  });
});

describe('isInitialState', () => {
  test('空きが1本以上あり他が満杯なら true（? を含む満杯も可）', () => {
    expect(isInitialState([['A', 'A', 'A', 'A'], ['B', '?', '?', '?'], ['', '', '', '']])).toBe(true);
  });
  test('空きが1本も無ければ false', () => {
    expect(isInitialState([['A', 'A', 'A', 'A'], ['B', 'B', 'B', 'B']])).toBe(false);
  });
  test('半端なボトルがあると false', () => {
    expect(isInitialState([['A', 'B', '', ''], ['', '', '', '']])).toBe(false);
  });
  test('全部空なら false（盤面未入力）', () => {
    expect(isInitialState([['', '', '', ''], ['', '', '', '']])).toBe(false);
  });
});

describe('applyRevealToEntry', () => {
  test('newTubes がスタート状態なら丸ごと返す', () => {
    const entry: UITube[] = [['?', '?', '?', '?']];
    const oldT: UITube[] = [['?', '?', '?', '?']];
    const newT: UITube[] = [['A', '?', '?', '?']]; // 満杯のまま → スタート状態
    expect(applyRevealToEntry(entry, oldT, newT)).toEqual(newT);
  });

  test('途中盤面の ?→色 を entry の該当 ? セルへ反映', () => {
    const entry: UITube[] = [['C', 'C', '?', '?']];
    const oldT: UITube[] = [['', '', '?', '?']]; // C ブロックを露出手で移動済み（途中盤面）
    const newT: UITube[] = [['', '', 'A', '?']]; // 露出した ? を A と判明
    expect(applyRevealToEntry(entry, oldT, newT)).toEqual([['C', 'C', 'A', '?']]);
  });

  test('entry の該当セルが ? でなければ書き込まない（誤上書き防止）', () => {
    const entry: UITube[] = [['C', 'C', 'D', '?']];
    const oldT: UITube[] = [['', '', '?', '?']];
    const newT: UITube[] = [['', '', 'A', '?']];
    expect(applyRevealToEntry(entry, oldT, newT)).toEqual([['C', 'C', 'D', '?']]);
  });

  test('途中盤面の訂正（旧値と entry が一致）を反映', () => {
    const entry: UITube[] = [['C', 'C', 'A', '?']]; // 以前 A と判明・保存済み
    const oldT: UITube[] = [['', '', 'A', '?']]; // 露出後、上に A が出ている途中盤面
    const newT: UITube[] = [['', '', 'B', '?']]; // A → B に訂正
    expect(applyRevealToEntry(entry, oldT, newT)).toEqual([['C', 'C', 'B', '?']]);
  });

  test('訂正で entry が旧値と一致しなければ書き込まない（誤上書き防止）', () => {
    const entry: UITube[] = [['C', 'C', 'D', '?']]; // entry は D（旧値 A と不一致）
    const oldT: UITube[] = [['', '', 'A', '?']];
    const newT: UITube[] = [['', '', 'B', '?']];
    expect(applyRevealToEntry(entry, oldT, newT)).toEqual([['C', 'C', 'D', '?']]);
  });
});

// UITube は上→下（index 3 が底）。internal は下→上。
describe('applyRevealToInitial', () => {
  test('1個の判明色を元レイアウトの同じ内部インデックスへ埋め戻す', () => {
    const initial: UITube[] = [['', '', 'A', '?']]; // internal ['?','A']
    const oldT: UITube[] = [['', '', '', '?']]; // A を移動済みの途中盤面 internal ['?']
    const newT: UITube[] = [['', '', '', 'B']]; // 露出した ? を B と判明
    expect(applyRevealToInitial(initial, oldT, newT)).toEqual([['', '', 'A', 'B']]);
  });

  test('同時に複数判明しても全部埋め戻す', () => {
    const initial: UITube[] = [['', '', 'A', '?'], ['', '', 'C', '?']];
    const oldT: UITube[] = [['', '', '', '?'], ['', '', '', '?']];
    const newT: UITube[] = [['', '', '', 'B'], ['', '', '', 'D']];
    expect(applyRevealToInitial(initial, oldT, newT)).toEqual([
      ['', '', 'A', 'B'],
      ['', '', 'C', 'D'],
    ]);
  });

  test('元レイアウトで既に具体色のセルは書き換えない', () => {
    const initial: UITube[] = [['', '', 'A', 'C']]; // 底は既知の C
    const oldT: UITube[] = [['', '', '', '?']];
    const newT: UITube[] = [['', '', '', 'B']];
    expect(applyRevealToInitial(initial, oldT, newT)).toEqual([['', '', 'A', 'C']]);
  });

  test('途中盤面で既に具体色だったセルは書き換えない（判明のみ反映）', () => {
    const initial: UITube[] = [['', '', '?', '?']]; // internal ['?','?']
    const oldT: UITube[] = [['', '', 'A', '?']]; // internal ['?','A'] — 上のセルは既知
    const newT: UITube[] = [['', '', 'B', '?']]; // A→B の訂正（判明ではない）
    expect(applyRevealToInitial(initial, oldT, newT)).toEqual([['', '', '?', '?']]);
  });

  test('本数・長さが食い違っても例外を投げず、対応するセルだけ埋め戻す', () => {
    const initial: UITube[] = [['', '', 'A', '?'], ['', '', '', 'D']];
    const oldT: UITube[] = [['', '', '', '?']]; // 1本しかない
    const newT: UITube[] = [['', '', '', 'B']];
    expect(() => applyRevealToInitial(initial, oldT, newT)).not.toThrow();
    expect(applyRevealToInitial(initial, oldT, newT)).toEqual([
      ['', '', 'A', 'B'],
      ['', '', '', 'D'],
    ]);
  });

  test('途中盤面のほうが長くても元レイアウトの長さ分だけ見る', () => {
    const initial: UITube[] = [['', '', '', '?']]; // internal ['?']
    const oldT: UITube[] = [['A', 'B', 'C', '?']]; // internal ['?','C','B','A']
    const newT: UITube[] = [['A', 'B', 'C', 'E']];
    expect(applyRevealToInitial(initial, oldT, newT)).toEqual([['', '', '', 'E']]);
  });
});

describe('applyConfirms / revertConfirms', () => {
  // 内部座標 (tube, index) は index 0 が底。UITube ['B','B','?','?'] の内部は ['?','?','B','B']
  const tubes: UITube[] = [['B', 'B', '?', '?']];

  test('元座標の ? を推定色で埋める', () => {
    expect(applyConfirms(tubes, [{ tube: 0, index: 1, color: 'C' }])).toEqual([['B', 'B', 'C', '?']]);
  });

  test('? でないセルには書き込まない', () => {
    expect(applyConfirms(tubes, [{ tube: 0, index: 3, color: 'C' }])).toEqual(tubes);
  });

  test('推定色と一致するセルを ? に戻す', () => {
    const confirmed: UITube[] = [['B', 'B', 'C', '?']];
    expect(revertConfirms(confirmed, [{ tube: 0, index: 1, color: 'C' }])).toEqual(tubes);
  });

  test('手で別の色に訂正されたセルは戻さない', () => {
    const corrected: UITube[] = [['B', 'B', 'D', '?']];
    expect(revertConfirms(corrected, [{ tube: 0, index: 1, color: 'C' }])).toEqual(corrected);
  });
});

describe('traceOrigins', () => {
  // 試験管1 = B,B,?,?（内部 ['?','?','B','B']）, 試験管2 = 空
  const initial: UITube[] = [['B', 'B', '?', '?'], ['', '', '', '']];

  test('0手のときは元盤面の ? 位置をそのまま指す', () => {
    const origins = traceOrigins(initial, [], 0);
    expect(origins[0]).toEqual([
      { tube: 0, index: 0 },
      { tube: 0, index: 1 },
      null,
      null,
    ]);
    expect(origins[1]).toEqual([]);
  });

  test('注いだ先でも ? 由来セルは元座標を保つ', () => {
    // B,B を空ボトルへ注ぐと試験管1 には ? 由来セルだけが残る
    const origins = traceOrigins(initial, [{ from: 0, to: 1 }], 1);
    expect(origins[0]).toEqual([{ tube: 0, index: 0 }, { tube: 0, index: 1 }]);
    expect(origins[1]).toEqual([null, null]);
  });

  test('? 由来セル自体が移動しても元座標を保つ', () => {
    // 試験管1 の ? 由来2マスを空ボトルへ移す（B を退かしてから）
    const moves = [{ from: 0, to: 1 }, { from: 0, to: 2 }];
    const board: UITube[] = [['B', 'B', '?', '?'], ['', '', '', ''], ['', '', '', '']];
    const origins = traceOrigins(board, moves, 2);
    expect(origins[0]).toEqual([]);
    expect(origins[2]).toEqual([{ tube: 0, index: 0 }, { tube: 0, index: 1 }]);
  });
});

describe('applyRevealAtOrigins', () => {
  // 元盤面: 試験管1 = A,A,?,?（内部 ['?','?','A','A']）, 試験管2 = 空
  const initial: UITube[] = [['A', 'A', '?', '?'], ['', '', '', '']];
  const origins = traceOrigins(initial, [{ from: 0, to: 1 }], 1);
  // 1手後の途中盤面: 試験管1 = ['','','?','?'], 試験管2 = ['','','A','A']
  const mid: UITube[] = [['', '', '?', '?'], ['', '', 'A', 'A']];

  test('途中盤面で判明した色を元盤面の該当セルへ書き戻す', () => {
    const next: UITube[] = [['', '', 'D', '?'], ['', '', 'A', 'A']];
    expect(applyRevealAtOrigins(initial, origins, mid, next)).toEqual([
      ['A', 'A', 'D', '?'],
      ['', '', '', ''],
    ]);
  });

  test('? 由来でないセルの変更は書き戻さない', () => {
    const next: UITube[] = [['', '', '?', '?'], ['', '', 'A', 'D']];
    expect(applyRevealAtOrigins(initial, origins, mid, next)).toEqual(initial);
  });
});
