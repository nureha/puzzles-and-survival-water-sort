import { describe, test, expect } from 'vitest';
import { canResearch } from '../solver/types';

describe('canResearch', () => {
  test('解が出ていなければ false', () => {
    expect(canResearch(null)).toBe(false);
  });
  test('solved は解けているので false', () => {
    expect(canResearch({ type: 'solved', moves: [] })).toBe(false);
  });
  test('unsolvable は true', () => {
    expect(canResearch({ type: 'unsolvable' })).toBe(true);
  });
  test('speculative は true', () => {
    expect(canResearch({ type: 'speculative', moves: [] })).toBe(true);
  });
  test('partial は true', () => {
    expect(canResearch({ type: 'partial', moves: [], revealHints: [] })).toBe(true);
  });
});
