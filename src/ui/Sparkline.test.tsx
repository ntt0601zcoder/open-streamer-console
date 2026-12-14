import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Sparkline, sparkPath } from './Sparkline';

describe('Sparkline', () => {
  it('sparkPath scales min to max: [1,2,3] in 120×40 starts at 0,40 and ends at 120,0', () => {
    const { line, area } = sparkPath([1, 2, 3], 120, 40);
    expect(line).toBe('M0,40L60,20L120,0');
    expect(area).toBe('M0,40L60,20L120,0L120,40L0,40Z');
  });

  it('a flat series sits at the middle', () => {
    expect(sparkPath([5, 5, 5], 120, 40).line).toBe('M0,20L60,20L120,20');
  });

  it('one point is a flat line', () => {
    expect(sparkPath([7], 120, 40).line).toBe('M0,20L120,20');
  });

  it('no point draws nothing', () => {
    expect(sparkPath([], 120, 40)).toEqual({ line: '', area: '' });
  });

  it('an img named by its label', () => {
    const { container } = render(<Sparkline points={[1, 3, 2]} label="Viewers, last 3 reads" tone="green" />);
    const svg = screen.getByRole('img', { name: 'Viewers, last 3 reads' });
    expect(svg).toHaveClass('sparkline');
    expect(svg).toHaveAttribute('viewBox', '0 0 120 40');
    expect(svg).toHaveAttribute('preserveAspectRatio', 'none');
    const line = container.querySelector('path.sparkline-line');
    expect(line).toHaveAttribute('stroke', 'var(--tblr-green)');
    expect(line).toHaveAttribute('stroke-width', '2');
    expect(line).toHaveAttribute('vector-effect', 'non-scaling-stroke');
    const area = container.querySelector('path.sparkline-area');
    expect(area).toHaveAttribute('fill', 'var(--tblr-green)');
    expect(area).toHaveAttribute('fill-opacity', '0.12');
  });

  it('the tone defaults to primary', () => {
    const { container } = render(<Sparkline points={[1, 2]} label="x" />);
    expect(container.querySelector('path.sparkline-line')).toHaveAttribute('stroke', 'var(--tblr-primary)');
  });
});
