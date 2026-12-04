import { describe, test, expect } from 'vitest';
import {
  isStartState,
  isInitialState,
  applyConfirms,
  revertConfirms,
  traceOrigins,
  applyEditsAtOrigins,
  applyRevealToEntry,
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

  test('0手のときは自分自身の座標を指す', () => {
    const origins = traceOrigins(initial, [], 0);
    expect(origins[0]).toEqual([
      { tube: 0, index: 0 },
      { tube: 0, index: 1 },
      { tube: 0, index: 2 },
      { tube: 0, index: 3 },
    ]);
    expect(origins[1]).toEqual([]);
  });

  test('注いだ先のセルも元の試験管の座標を保つ', () => {
    // B,B を空ボトルへ注ぐ。注ぎ先の2マスは元は試験管1 の上2マス。
    const origins = traceOrigins(initial, [{ from: 0, to: 1 }], 1);
    expect(origins[0]).toEqual([{ tube: 0, index: 0 }, { tube: 0, index: 1 }]);
    expect(origins[1]).toEqual([{ tube: 0, index: 2 }, { tube: 0, index: 3 }]);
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

describe('applyEditsAtOrigins', () => {
  // 元盤面: 試験管1 = A,A,?,?（内部 ['?','?','A','A']）, 試験管2 = 空
  const initial: UITube[] = [['A', 'A', '?', '?'], ['', '', '', '']];
  const origins = traceOrigins(initial, [{ from: 0, to: 1 }], 1);
  // 1手後の途中盤面: 試験管1 = ['','','?','?'], 試験管2 = ['','','A','A']
  const mid: UITube[] = [['', '', '?', '?'], ['', '', 'A', 'A']];

  test('途中盤面で判明した色を元盤面の該当セルへ書き戻す', () => {
    const next: UITube[] = [['', '', 'D', '?'], ['', '', 'A', 'A']];
    expect(applyEditsAtOrigins(initial, origins, mid, next)).toEqual([
      ['A', 'A', 'D', '?'],
      ['', '', '', ''],
    ]);
  });

  test('既知色の訂正も元のセルへ書き戻す（注ぎ先で直しても元の試験管へ）', () => {
    // 注ぎ先（試験管2）の一番上 A は、元盤面では試験管1 の一番上のセル
    const next: UITube[] = [['', '', '?', '?'], ['', '', 'D', 'A']];
    expect(applyEditsAtOrigins(initial, origins, mid, next)).toEqual([
      ['D', 'A', '?', '?'],
      ['', '', '', ''],
    ]);
  });

  test('元のセルが旧値と一致しなければ書き戻さない', () => {
    const target: UITube[] = [['X', 'A', '?', '?'], ['', '', '', '']];
    const next: UITube[] = [['', '', '?', '?'], ['', '', 'D', 'A']];
    expect(applyEditsAtOrigins(target, origins, mid, next)).toEqual(target);
  });
});
