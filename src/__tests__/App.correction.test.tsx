import { describe, test, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../App';
import type { SolveResult } from '../solver/types';

let nextResult: SolveResult = { type: 'unsolvable' };

class FakeWorker {
  onmessage: ((e: MessageEvent) => void) | null = null;
  onerror: (() => void) | null = null;
  postMessage() {
    queueMicrotask(() =>
      this.onmessage?.({ data: { type: 'result', result: nextResult } } as MessageEvent),
    );
  }
  terminate() {}
}

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal('Worker', FakeWorker);
});

/** 盤面全体を 'BBCC' 形式（空セルは _）の配列で読む */
const board = () =>
  screen
    .getAllByRole('textbox')
    .map(i => (i as HTMLInputElement).value || '_')
    .reduce<string[]>((acc, v, i) => {
      if (i % 4 === 0) acc.push('');
      acc[acc.length - 1] += v;
      return acc;
    }, []);

describe('手順の途中で既知色を訂正したとき', () => {
  // 試験管1 = BBCC, 試験管2 = EEDD, 試験管3・4 = 空
  // 手順: 試験管1→3（BB を注ぐ）, 試験管2→1（EE を注ぐ）
  // 2手後: 試験管1 = EECC, 試験管2 = __DD, 試験管3 = __BB
  // このとき試験管1 の一番上の E は、元盤面では試験管2 の一番上のセルから来ている。
  async function setup(user: ReturnType<typeof userEvent.setup>) {
    render(<App />);
    await user.click(screen.getByRole('button', { name: '+' }));
    const cells = { 0: 'B', 1: 'B', 2: 'C', 3: 'C', 4: 'E', 5: 'E', 6: 'D', 7: 'D' };
    for (const [index, value] of Object.entries(cells)) {
      await user.type(screen.getAllByRole('textbox')[Number(index)], value);
    }
    nextResult = { type: 'solved', moves: [{ from: 0, to: 2 }, { from: 1, to: 0 }] };
    await user.click(screen.getByRole('button', { name: '解く' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: '最初からやり直す' })).toBeEnabled(),
    );
    await user.click(await screen.findByRole('checkbox', { name: /試験管1 → 試験管3/ }));
    await user.click(await screen.findByRole('checkbox', { name: /試験管2 → 試験管1/ }));
    await waitFor(() => expect(board()).toEqual(['EECC', '__DD', '__BB', '____']));
  }

  test('訂正後の途中盤面がそのまま残る（元盤面へ巻き戻らない）', async () => {
    const user = userEvent.setup();
    await setup(user);

    await user.type(screen.getAllByRole('textbox')[0], 'F');

    await waitFor(() => expect(board()).toEqual(['FECC', '__DD', '__BB', '____']));
  });

  test('訂正は記憶盤面の元のセルへ反映される', async () => {
    const user = userEvent.setup();
    await setup(user);

    await user.type(screen.getAllByRole('textbox')[0], 'F');
    await user.click(screen.getByRole('button', { name: '最初からやり直す' }));

    // 訂正したセルの出どころは試験管2 の一番上。試験管1 の最下段ではない。
    expect(board()).toEqual(['BBCC', 'FEDD', '____', '____']);
  });
});
