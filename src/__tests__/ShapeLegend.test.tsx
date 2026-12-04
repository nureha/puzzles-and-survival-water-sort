import { test, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ShapeLegend } from '../components/ShapeLegend';

const entries = (container: HTMLElement) =>
  [...container.querySelectorAll<HTMLElement>('.shape-entry')];

test('凡例に矢じり(M)が含まれる', () => {
  render(<ShapeLegend />);
  expect(screen.getByTitle('矢じり')).toHaveTextContent('M');
});

test('矢じりは記号を図形として描画する', () => {
  render(<ShapeLegend />);
  // 対応する Unicode 文字が無いため SVG で描く。fill は背景に追従させる。
  const svg = screen.getByTitle('矢じり').querySelector('svg');
  expect(svg).not.toBeNull();
  expect(svg!.querySelector('path')).toHaveAttribute('fill', 'currentColor');
});

test('凡例にバツ(N)が含まれる', () => {
  render(<ShapeLegend />);
  expect(screen.getByTitle('バツ')).toHaveTextContent('N');
});

test('バツは絵文字ではなくテキストとして描画する（背景色に文字色を追従させるため）', () => {
  render(<ShapeLegend />);
  // U+2716 は絵文字異体字列を持つため、U+FE0E を付けてテキスト表示に固定する
  const symbol = screen.getByTitle('バツ').querySelector('.shape-entry-symbol');
  expect(symbol).toHaveTextContent('\u2716\uFE0E');
});

test('凡例の全図形に重複しない色が割り当てられている', () => {
  const { container } = render(<ShapeLegend />);
  const colors = entries(container).map(e => e.style.backgroundColor);
  expect(colors).toHaveLength(14);
  // '#888' は LETTER_COLORS に色が無いときのフォールバック
  expect(colors).not.toContain('rgb(136, 136, 136)');
  expect(new Set(colors).size).toBe(colors.length);
});
