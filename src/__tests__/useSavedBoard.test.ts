import { describe, test, expect, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useSavedBoard } from '../hooks/useSavedBoard';
import type { UITube } from '../solver/types';

const BOARD: UITube[] = [['A', 'A', 'A', 'A'], ['', '', '', '']];
const OTHER: UITube[] = [['B', 'B', 'B', 'B'], ['', '', '', '']];

describe('useSavedBoard', () => {
  beforeEach(() => localStorage.clear());

  test('保存前は null', () => {
    const { result } = renderHook(() => useSavedBoard());
    expect(result.current.savedBoard).toBeNull();
  });

  test('saveBoard した盤面は再マウント後も読み出せる', () => {
    const { result } = renderHook(() => useSavedBoard());
    act(() => result.current.saveBoard(BOARD));

    const remounted = renderHook(() => useSavedBoard());
    expect(remounted.result.current.savedBoard?.tubes).toEqual(BOARD);
  });

  test('saveBoard は常に上書きし、保持するのは1件だけ', () => {
    const { result } = renderHook(() => useSavedBoard());
    act(() => result.current.saveBoard(BOARD));
    act(() => result.current.saveBoard(OTHER));
    expect(result.current.savedBoard?.tubes).toEqual(OTHER);
  });

  test('旧キーの複数保存データは初回読み込みで破棄される', () => {
    localStorage.setItem(
      'pas-water-sort-saves',
      JSON.stringify([{ id: 'x', name: '旧', tubes: BOARD, savedAt: 1 }]),
    );
    const { result } = renderHook(() => useSavedBoard());
    expect(result.current.savedBoard).toBeNull();
    expect(localStorage.getItem('pas-water-sort-saves')).toBeNull();
  });

  test('壊れた保存データは null として扱う', () => {
    localStorage.setItem('pas-water-sort-board', '{壊れたJSON');
    const { result } = renderHook(() => useSavedBoard());
    expect(result.current.savedBoard).toBeNull();
  });
});
