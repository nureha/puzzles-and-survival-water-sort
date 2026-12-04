import { describe, test, expect, beforeEach, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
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
  nextResult = { type: 'unsolvable' };
  vi.stubGlobal('Worker', FakeWorker);
});

async function typeBoard(user: ReturnType<typeof userEvent.setup>, cells: Record<number, string>) {
  for (const [index, value] of Object.entries(cells)) {
    const inputs = screen.getAllByRole('textbox');
    await user.type(inputs[Number(index)], value);
  }
}

const solve = (user: ReturnType<typeof userEvent.setup>) =>
  user.click(screen.getByRole('button', { name: '解く' }));

describe('再探索できる状態での「解く」', () => {
  test('手順を進めた状態で押すと、その盤面から探し直す', async () => {
    const user = userEvent.setup();
    render(<App />);
    await typeBoard(user, { 0: 'A', 1: 'A', 2: 'A', 3: 'A', 4: 'B', 5: 'B', 6: 'B', 7: 'B' });

    nextResult = { type: 'speculative', moves: [{ from: 0, to: 2, isSpeculative: true }] };
    await solve(user);
    expect(await screen.findByText(/推定手順：/)).toBeInTheDocument();

    await user.click(await screen.findByRole('checkbox', { name: /試験管1 → 試験管3/ }));

    // 再探索なら「手順の途中から探したが駄目だった」側の文面になる
    nextResult = { type: 'unsolvable' };
    await solve(user);
    expect(
      await screen.findByText('この盤面（手順の途中）からは解が見つかりませんでした。'),
    ).toBeInTheDocument();
    expect(screen.queryByText('解が見つかりませんでした')).not.toBeInTheDocument();
  });

  test('手順を進めていなければ通常の「解く」として動く（? を補完する）', async () => {
    const user = userEvent.setup();
    render(<App />);
    await typeBoard(user, { 0: 'A', 1: 'A', 4: 'B', 5: 'B', 8: 'C', 9: 'C' });

    await solve(user);

    expect(
      screen.getAllByRole('textbox').slice(0, 4).map(i => (i as HTMLInputElement).value),
    ).toEqual(['A', 'A', '?', '?']);
  });

  test('解なしのあと深い探索モードで「解く」を押すと、アイテム要否の案内が出る', async () => {
    const user = userEvent.setup();
    render(<App />);
    await typeBoard(user, { 0: 'A', 1: 'A', 2: 'A', 3: 'A', 4: 'B', 5: 'B', 6: 'B', 7: 'B' });

    await solve(user);
    expect(
      await screen.findByText(/深い探索モード（最大120秒）をオンにして/),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('checkbox', { name: /深い探索モード/ }));
    await solve(user);

    expect(
      await screen.findByText(
        'アイテム（空き試験管の追加など）を使用しないとクリアできない盤面の可能性があります。',
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByText('この盤面（手順の途中）からは解が見つかりませんでした。'),
    ).not.toBeInTheDocument();
  });
});
