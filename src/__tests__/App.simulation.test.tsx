import { describe, test, expect, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../App';

beforeEach(() => localStorage.clear());

/** inputs[tube*4 + cell] に1文字ずつ入力する */
async function typeBoard(user: ReturnType<typeof userEvent.setup>, cells: Record<number, string>) {
  for (const [index, value] of Object.entries(cells)) {
    const inputs = screen.getAllByRole('textbox');
    await user.type(inputs[Number(index)], value);
  }
}

const values = (from: number, to: number) =>
  screen.getAllByRole('textbox').slice(from, to).map(i => (i as HTMLInputElement).value);

describe('シミュレーションモードへの切り替え', () => {
  test('未入力の下側セルが ? で埋められる', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: '+' }));
    // 各試験管の上2マスだけ入力。残り候補が A/B/C の3色あるため推定は働かない。
    await typeBoard(user, { 0: 'A', 1: 'A', 4: 'B', 5: 'B', 8: 'C', 9: 'C' });

    await user.click(screen.getByRole('button', { name: 'シミュレーション' }));

    await waitFor(() => expect(values(0, 4)).toEqual(['A', 'A', '?', '?']));
    expect(values(4, 8)).toEqual(['B', 'B', '?', '?']);
    expect(values(12, 16)).toEqual(['', '', '', '']); // 空の試験管は空のまま
  });

  test('一意に決まる ? は具体色へ推定される', async () => {
    const user = userEvent.setup();
    render(<App />);
    // A×3, B×4 既知 → 残りは A×1。隣が B なので ? は A に確定する
    await typeBoard(user, { 0: 'A', 1: 'B', 2: 'A', 3: 'B', 4: 'B', 5: 'A', 6: 'B', 7: '?' });

    await user.click(screen.getByRole('button', { name: 'シミュレーション' }));

    await waitFor(() => expect(values(4, 8)).toEqual(['B', 'A', 'B', 'A']));
  });
});
