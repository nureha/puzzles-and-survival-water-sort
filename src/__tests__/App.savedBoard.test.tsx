import { describe, test, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../App';
import type { Move, SolveResult } from '../solver/types';

// solver.worker をスタブ。postMessage のたびに nextResult を返す。
let nextResult: SolveResult = { type: 'unsolvable' };

class FakeWorker {
  onmessage: ((e: MessageEvent) => void) | null = null;
  onerror: (() => void) | null = null;
  postMessage() {
    queueMicrotask(() => this.onmessage?.({ data: { type: 'result', result: nextResult } } as MessageEvent));
  }
  terminate() {}
}

beforeEach(() => {
  localStorage.clear();
  nextResult = { type: 'unsolvable' };
  vi.stubGlobal('Worker', FakeWorker);
});

const restartButton = () => screen.getByRole('button', { name: '最初からやり直す' });

const addTube = (user: ReturnType<typeof userEvent.setup>) =>
  user.click(screen.getByRole('button', { name: '+' }));

/** inputs[tube*4 + cell] に1文字ずつ入力する */
async function typeBoard(user: ReturnType<typeof userEvent.setup>, cells: Record<number, string>) {
  for (const [index, value] of Object.entries(cells)) {
    const inputs = screen.getAllByRole('textbox');
    await user.type(inputs[Number(index)], value);
  }
}

describe('盤面の自動保存と「最初からやり直す」', () => {
  test('保存された盤面が無ければ disabled', () => {
    render(<App />);
    expect(restartButton()).toBeDisabled();
  });

  test('初期状態で「解く」を押すと盤面が保存され、ボタンが有効になる', async () => {
    const user = userEvent.setup();
    render(<App />);
    // 試験管1 = AAAA, 試験管2 = BBBB, 試験管3 = 空 → 初期状態
    await typeBoard(user, { 0: 'A', 1: 'A', 2: 'A', 3: 'A', 4: 'B', 5: 'B', 6: 'B', 7: 'B' });
    await user.click(screen.getByRole('button', { name: '解く' }));
    await waitFor(() => expect(restartButton()).toBeEnabled());
  });

  test('半端なボトルがある盤面で「解く」を押しても保存されない', async () => {
    const user = userEvent.setup();
    render(<App />);
    await typeBoard(user, { 2: 'A', 3: 'A' }); // 下2マスだけ = 途中盤面
    await user.click(screen.getByRole('button', { name: '解く' }));
    await waitFor(() => expect(screen.queryByText('探索中')).not.toBeInTheDocument());
    expect(restartButton()).toBeDisabled();
  });

  test('手順を進めたあと「最初からやり直す」で保存盤面に戻る', async () => {
    const user = userEvent.setup();
    nextResult = { type: 'solved', moves: [{ from: 0, to: 2 }] };
    render(<App />);
    await typeBoard(user, { 0: 'A', 1: 'A', 2: 'A', 3: 'A', 4: 'B', 5: 'B', 6: 'B', 7: 'B' });
    await user.click(screen.getByRole('button', { name: '解く' }));
    await waitFor(() => expect(restartButton()).toBeEnabled());

    await user.click(await screen.findByRole('checkbox', { name: /試験管1 → 試験管3/ }));
    await waitFor(() => expect(screen.getAllByRole('textbox')[0]).toHaveValue(''));

    await user.click(restartButton());
    const inputs = screen.getAllByRole('textbox');
    expect(inputs.slice(0, 4).map(i => (i as HTMLInputElement).value)).toEqual(['A', 'A', 'A', 'A']);
    expect(inputs.slice(8, 12).map(i => (i as HTMLInputElement).value)).toEqual(['', '', '', '']);
  });

  test('手順消化中に判明した色が保存盤面へ反映される', async () => {
    const user = userEvent.setup();
    nextResult = { type: 'solved', moves: [{ from: 1, to: 3 }] };
    render(<App />);
    await addTube(user);
    // 各試験管の下2マスが未判明（? は下へ伝播）、試験管4 は空
    await typeBoard(user, { 0: 'A', 1: 'A', 2: '?', 4: 'B', 5: 'B', 6: '?', 8: 'C', 9: 'C', 10: '?' });
    await user.click(screen.getByRole('button', { name: '解く' }));
    await waitFor(() => expect(restartButton()).toBeEnabled());

    // 上段の B,B を空ボトルへ注ぐと試験管2 は下2マスの ?,? だけになる
    await user.click(await screen.findByRole('checkbox', { name: /試験管2 → 試験管4/ }));
    await waitFor(() => expect(screen.getAllByRole('textbox')[4]).toHaveValue(''));

    // 露出した ?（試験管2 の上端 = セル3番目）が D と判明
    await user.type(screen.getAllByRole('textbox')[6], 'D');
    await user.click(restartButton());

    const inputs = screen.getAllByRole('textbox');
    expect(inputs.slice(4, 8).map(i => (i as HTMLInputElement).value)).toEqual(['B', 'B', 'D', '?']);
  });
});

describe('「解く」時の ? 自動補完', () => {
  test('下が未入力の試験管は ? で埋められ、初期状態として保存される', async () => {
    const user = userEvent.setup();
    render(<App />);
    await addTube(user);
    // 各試験管の上2マスだけ入力（下は見えていない）。残り候補が A/B/C の3色あるため
    // inferUnknowns は何も確定できず、autoFillUnknown の結果だけが残る。
    await typeBoard(user, { 0: 'A', 1: 'A', 4: 'B', 5: 'B', 8: 'C', 9: 'C' });
    await user.click(screen.getByRole('button', { name: '解く' }));

    await waitFor(() =>
      expect(
        screen.getAllByRole('textbox').slice(0, 4).map(i => (i as HTMLInputElement).value),
      ).toEqual(['A', 'A', '?', '?']),
    );
    expect(restartButton()).toBeEnabled();
  });

  test('一意に決まる ? は具体色へ推定される', async () => {
    const user = userEvent.setup();
    render(<App />);
    // A×3, B×4 既知 → 残りは A×1。隣が B なので ? は A に確定する
    await typeBoard(user, { 0: 'A', 1: 'B', 2: 'A', 3: 'B', 4: 'B', 5: 'A', 6: 'B', 7: '?' });
    await user.click(screen.getByRole('button', { name: '解く' }));

    await waitFor(() => expect(screen.getAllByRole('textbox')[7]).toHaveValue('A'));
  });
});

describe('推定手順の実行による ? の確定', () => {
  // 5本。試験管1〜3 は上2マスが既知・下2マスが未判明、試験管4・5 は空。
  // 残り候補が A/B/C の3色あるため inferUnknowns は何も確定しない。
  const SPEC_BOARD = { 0: 'A', 1: 'A', 2: '?', 4: 'B', 5: 'B', 6: '?', 8: 'C', 9: 'C', 10: '?' };

  async function setup(user: ReturnType<typeof userEvent.setup>, moves: Move[]) {
    render(<App />);
    await addTube(user);
    await addTube(user);
    await typeBoard(user, SPEC_BOARD);
    nextResult = { type: 'speculative', moves };
    await user.click(screen.getByRole('button', { name: '解く' }));
    await waitFor(() => expect(restartButton()).toBeEnabled());
  }

  const tube1 = () =>
    screen.getAllByRole('textbox').slice(0, 4).map(i => (i as HTMLInputElement).value);

  // 試験管1 の下から2マス目（内部 index 1）を C と推定した手
  const confirmingMove: Move = {
    from: 0,
    to: 3,
    isSpeculative: true,
    confirms: [{ tube: 0, index: 1, color: 'C' }],
  };

  test('推定手をチェックすると ? が推定色に置き換わる', async () => {
    const user = userEvent.setup();
    await setup(user, [confirmingMove]);

    await user.click(await screen.findByRole('checkbox', { name: /試験管1 → 試験管4/ }));
    await waitFor(() => expect(tube1()).toEqual(['', '', 'C', '?']));
  });

  test('確定した色は記憶盤面にも反映される', async () => {
    const user = userEvent.setup();
    await setup(user, [confirmingMove]);

    await user.click(await screen.findByRole('checkbox', { name: /試験管1 → 試験管4/ }));
    await waitFor(() => expect(tube1()).toEqual(['', '', 'C', '?']));

    await user.click(restartButton());
    expect(tube1()).toEqual(['A', 'A', 'C', '?']);
  });

  test('チェックを外すと ? に戻る', async () => {
    const user = userEvent.setup();
    await setup(user, [confirmingMove]);

    const step = await screen.findByRole('checkbox', { name: /試験管1 → 試験管4/ });
    await user.click(step);
    await waitFor(() => expect(tube1()).toEqual(['', '', 'C', '?']));

    await user.click(screen.getByRole('checkbox', { name: /試験管1 → 試験管4/ }));
    await waitFor(() => expect(tube1()).toEqual(['A', 'A', '?', '?']));

    await user.click(restartButton());
    expect(tube1()).toEqual(['A', 'A', '?', '?']);
  });

  test('推定解の途中で手入力した判明色は、次の手へ進めても失われない', async () => {
    const user = userEvent.setup();
    await setup(user, [{ from: 0, to: 3 }, { from: 1, to: 4 }]);

    await user.click(await screen.findByRole('checkbox', { name: /試験管1 → 試験管4/ }));
    await waitFor(() => expect(tube1()).toEqual(['', '', '?', '?']));

    // 露出した ? を手入力で D と判明させる
    await user.type(screen.getAllByRole('textbox')[2], 'D');
    await waitFor(() => expect(tube1()).toEqual(['', '', 'D', '?']));

    await user.click(await screen.findByRole('checkbox', { name: /試験管2 → 試験管5/ }));
    await waitFor(() => expect(tube1()).toEqual(['', '', 'D', '?']));

    await user.click(restartButton());
    expect(tube1()).toEqual(['A', 'A', 'D', '?']);
  });
});
