import { useState, useCallback } from 'react';
import type { UITube } from '../solver/types';

const STORAGE_KEY = 'pas-water-sort-board';
// 複数保存をやめる前のキー。読み込み時に破棄する。
const LEGACY_STORAGE_KEY = 'pas-water-sort-saves';

export type SavedBoard = {
  tubes: UITube[];
  savedAt: number;
};

function loadFromStorage(): SavedBoard | null {
  localStorage.removeItem(LEGACY_STORAGE_KEY);
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as SavedBoard) : null;
  } catch {
    return null;
  }
}

export function useSavedBoard() {
  const [savedBoard, setSavedBoard] = useState<SavedBoard | null>(loadFromStorage);

  const saveBoard = useCallback((tubes: UITube[]) => {
    const entry: SavedBoard = { tubes, savedAt: Date.now() };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(entry));
    setSavedBoard(entry);
  }, []);

  return { savedBoard, saveBoard };
}
