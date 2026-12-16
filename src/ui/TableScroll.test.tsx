import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TableScroll } from './TableScroll';

/** A ResizeObserver whose callbacks the test calls. */
let observers: (() => void)[] = [];

beforeEach(() => {
  observers = [];
  vi.stubGlobal(
    'ResizeObserver',
    class {
      private readonly cb: () => void;
      constructor(cb: () => void) {
        this.cb = cb;
        observers.push(() => this.cb());
      }
      observe() {}
      disconnect() {}
    },
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Gives the box a width and its content a width, then tells the observers. */
function size(box: HTMLElement, client: number, scroll: number) {
  Object.defineProperty(box, 'clientWidth', { configurable: true, value: client });
  Object.defineProperty(box, 'scrollWidth', { configurable: true, value: scroll });
  act(() => {
    for (const o of observers) o();
  });
}

const table = (
  <table>
    <caption>Samples</caption>
    <tbody>
      <tr>
        <td>1</td>
      </tr>
    </tbody>
  </table>
);

describe('TableScroll', () => {
  it('a table that fits is a plain box: no tab stop, no group', () => {
    const { container } = render(<TableScroll label="Samples">{table}</TableScroll>);
    const box = container.firstElementChild as HTMLElement;
    size(box, 600, 600);
    expect(box).toHaveClass('table-responsive', 'table-wrap');
    expect(box).not.toHaveAttribute('tabindex');
    expect(screen.queryByRole('group')).toBeNull();
    // A table that fits leaves the box unclipped, so its header can stick to the page.
    expect(box).toHaveAttribute('data-fits');
  });

  it('a table wider than its box makes the box a named group in the tab order (no extra landmark), so a keyboard can scroll it', () => {
    const { container } = render(<TableScroll label="Samples">{table}</TableScroll>);
    const box = container.firstElementChild as HTMLElement;
    size(box, 320, 700);
    expect(box).not.toHaveAttribute('data-fits');
    expect(box).toHaveAttribute('tabindex', '0');
    expect(screen.getByRole('group', { name: 'Samples' })).toBe(box);
    expect(screen.queryByRole('region')).toBeNull();
    // Once it fits again, it is a plain box again.
    size(box, 800, 700);
    expect(box).toHaveAttribute('data-fits');
    expect(box).not.toHaveAttribute('tabindex');
    expect(screen.queryByRole('group')).toBeNull();
  });

  it('unmeasured (no ResizeObserver) it keeps scrolling, the safe default: no data-fits', () => {
    vi.stubGlobal('ResizeObserver', undefined);
    const { container } = render(<TableScroll label="Samples">{table}</TableScroll>);
    expect(container.firstElementChild).not.toHaveAttribute('data-fits');
  });

  it('keeps the class it is given, and its other attributes', () => {
    const { container } = render(
      <TableScroll label="Targets" className="table-wrap url-table" aria-busy="true">
        {table}
      </TableScroll>,
    );
    const box = container.firstElementChild as HTMLElement;
    expect(box.className).toBe('table-wrap url-table');
    expect(box).toHaveAttribute('aria-busy', 'true');
  });
});
