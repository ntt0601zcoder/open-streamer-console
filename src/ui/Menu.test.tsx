import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Menu } from './Menu';

function Harness({ align }: { align?: 'start' | 'end' }) {
  return (
    <>
      <p>Outside</p>
      <Menu label="Live" {...(align === undefined ? {} : { align })}>
        {(close) => (
          <>
            <button type="button" className="dropdown-item">
              First
            </button>
            <button type="button" className="dropdown-item" onClick={() => close(true)}>
              Last
            </button>
          </>
        )}
      </Menu>
      <button type="button">After</button>
    </>
  );
}

const toggle = () => screen.getByRole('button', { name: 'Live' });

describe('Menu', () => {
  it('a click opens the panel and sets aria-expanded', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    expect(toggle()).toHaveAttribute('aria-expanded', 'false');
    expect(toggle()).toHaveClass('dropdown-toggle');
    expect(toggle().closest('.dropdown')).not.toBeNull();
    expect(screen.queryByRole('button', { name: 'First' })).toBeNull();
    await user.click(toggle());
    expect(toggle()).toHaveAttribute('aria-expanded', 'true');
    const panel = document.getElementById(toggle().getAttribute('aria-controls') ?? '');
    expect(panel).toHaveClass('dropdown-menu', 'show');
    expect(panel).toContainElement(screen.getByRole('button', { name: 'First' }));
    await user.click(toggle());
    expect(toggle()).toHaveAttribute('aria-expanded', 'false');
  });

  it('the open panel carries data-bs-popper="static", and dropdown-menu-end with align end', async () => {
    const user = userEvent.setup();
    const { unmount } = render(<Harness />);
    await user.click(toggle());
    let panel = document.querySelector('.dropdown-menu');
    expect(panel).toHaveAttribute('data-bs-popper', 'static');
    expect(panel).not.toHaveClass('dropdown-menu-end');
    unmount();
    render(<Harness align="end" />);
    await user.click(toggle());
    panel = document.querySelector('.dropdown-menu');
    expect(panel).toHaveAttribute('data-bs-popper', 'static');
    expect(panel).toHaveClass('dropdown-menu-end');
  });

  it('Esc closes it and focuses the toggle', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(toggle());
    await user.tab();
    expect(screen.getByRole('button', { name: 'First' })).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(toggle()).toHaveAttribute('aria-expanded', 'false');
    expect(toggle()).toHaveFocus();
  });

  it('a pointerdown outside closes it', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(toggle());
    await user.click(screen.getByText('Outside'));
    expect(toggle()).toHaveAttribute('aria-expanded', 'false');
  });

  it('tabbing past the last item closes it', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(toggle());
    await user.tab();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Last' })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'After' })).toHaveFocus();
    expect(toggle()).toHaveAttribute('aria-expanded', 'false');
  });

  it('close(true) from an item focuses the toggle', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(toggle());
    await user.click(screen.getByRole('button', { name: 'Last' }));
    expect(toggle()).toHaveAttribute('aria-expanded', 'false');
    expect(toggle()).toHaveFocus();
  });

  it('names the toggle with ariaLabel and marks it current', () => {
    render(
      <Menu label="alice" ariaLabel="User menu: alice, editor" current toggleClassName="nav-link">
        {() => null}
      </Menu>,
    );
    const t = screen.getByRole('button', { name: 'User menu: alice, editor' });
    expect(t).toHaveAttribute('aria-current', 'true');
    expect(t).toHaveClass('dropdown-toggle', 'nav-link');
  });

  it('the default placement is today\'s: no inline position, data-bs-popper="static"', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(toggle());
    const panel = document.querySelector('.dropdown-menu') as HTMLElement;
    expect(panel).toHaveAttribute('data-bs-popper', 'static');
    expect(panel.getAttribute('style')).toBeNull();
    expect(panel).not.toHaveAttribute('data-placement');
  });
});

/** A box: what getBoundingClientRect answers. */
const rect = (left: number, top: number, width: number, height: number) =>
  ({
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
    x: left,
    y: top,
    toJSON: () => ({}),
  }) as DOMRect;

/**
 * jsdom has no layout: the toggle's and the panel's boxes are stubbed, in a
 * 375×812 window. tog is the toggle's box, size the panel's. The panel is
 * measured on the viewport's foot, which is at foot: 812, or less with a
 * horizontal scrollbar there.
 */
function stubLayout(tog: DOMRect, size: { width: number; height: number }, foot = 812) {
  vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(375);
  vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(812);
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    if (this.classList.contains('dropdown-toggle')) return tog;
    if (this.classList.contains('dropdown-menu')) return rect(0, foot - size.height, size.width, size.height);
    return rect(0, 0, 0, 0);
  });
}

function Fixed({ align }: { align?: 'start' | 'end' }) {
  return (
    <div className="scroller" data-testid="scroller">
      <Menu label="Switch" placement="fixed" {...(align === undefined ? {} : { align })}>
        {() => (
          <>
            <button type="button" className="dropdown-item">
              One
            </button>
            <button type="button" className="dropdown-item">
              Two
            </button>
          </>
        )}
      </Menu>
      <button type="button">Elsewhere</button>
    </div>
  );
}

const switchToggle = () => screen.getByRole('button', { name: 'Switch' });
const panelOf = () => document.querySelector('.dropdown-menu') as HTMLElement | null;

describe('Menu placement fixed', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('placement fixed: the panel is fixed below the toggle', async () => {
    const user = userEvent.setup();
    stubLayout(rect(40, 100, 32, 32), { width: 200, height: 150 });
    const { unmount } = render(<Fixed />);
    await user.click(switchToggle());
    let panel = panelOf() as HTMLElement;
    expect(panel.style.position).toBe('fixed');
    expect(panel.style.top).toBe('134px');
    expect(panel.style.left).toBe('40px');
    expect(panel.style.margin).toBe('0px');
    expect(panel.style.bottom).toBe('auto');
    expect(panel).toHaveAttribute('data-placement', 'bottom');
    unmount();

    // align end: the right edges line up (72 - 200 is past the left edge: clamped to 8).
    stubLayout(rect(300, 100, 32, 32), { width: 200, height: 150 });
    const end = render(<Fixed align="end" />);
    await user.click(switchToggle());
    panel = panelOf() as HTMLElement;
    expect(panel.style.left).toBe('132px');
    end.unmount();

    // A panel wider than the room is clamped 8 px inside the viewport.
    stubLayout(rect(300, 100, 32, 32), { width: 200, height: 150 });
    render(<Fixed />);
    await user.click(switchToggle());
    expect((panelOf() as HTMLElement).style.left).toBe('167px');
  });

  it("near the viewport's foot it opens upward", async () => {
    const user = userEvent.setup();
    stubLayout(rect(40, 760, 32, 32), { width: 200, height: 150 });
    render(<Fixed />);
    await user.click(switchToggle());
    const panel = panelOf() as HTMLElement;
    expect(panel).toHaveAttribute('data-placement', 'top');
    // Its foot is held 2 px above the toggle, so a panel whose content grows while open grows
    // upward, away from the toggle, rather than over it.
    expect(panel.style.bottom).toBe(`${812 - (760 - 2)}px`);
    expect(panel.style.top).toBe('auto');
  });

  it('a panel that fits may still grow only into its room, then scrolls inside', async () => {
    const user = userEvent.setup();
    // Upward: 760 - 2 - 8 = 750.
    stubLayout(rect(40, 760, 32, 32), { width: 200, height: 150 });
    const up = render(<Fixed />);
    await user.click(switchToggle());
    expect((panelOf() as HTMLElement).style.maxHeight).toBe('750px');
    expect((panelOf() as HTMLElement).style.overflowY).toBe('auto');
    up.unmount();
    vi.restoreAllMocks();
    // Downward: 812 - 8 - (132 + 2) = 670.
    stubLayout(rect(40, 100, 32, 32), { width: 200, height: 150 });
    render(<Fixed />);
    await user.click(switchToggle());
    expect((panelOf() as HTMLElement).style.maxHeight).toBe('670px');
  });

  it("the viewport's foot is measured, above a horizontal scrollbar", async () => {
    const user = userEvent.setup();
    // 15 px of scrollbar: bottom counts from 797, not from innerHeight's 812.
    stubLayout(rect(40, 740, 32, 32), { width: 200, height: 150 }, 797);
    render(<Fixed />);
    await user.click(switchToggle());
    expect((panelOf() as HTMLElement).style.bottom).toBe(`${797 - (740 - 2)}px`);
  });

  it('with no room either way it scrolls inside', async () => {
    const user = userEvent.setup();
    // Below: 812 - 8 - (432 + 2) = 370; above: 400 - 2 - 8 = 390.
    stubLayout(rect(40, 400, 32, 32), { width: 200, height: 600 });
    render(<Fixed />);
    await user.click(switchToggle());
    const panel = panelOf() as HTMLElement;
    expect(panel).toHaveAttribute('data-placement', 'top');
    expect(panel.style.maxHeight).toBe('390px');
    expect(panel.style.overflowY).toBe('auto');
    // 390 px tall with its foot 2 px above the toggle: its top is 8 px from the viewport's.
    expect(panel.style.bottom).toBe(`${812 - (400 - 2)}px`);
    expect(panel.style.top).toBe('auto');
  });

  it('it closes on a page scroll, a scroll of an ancestor and a resize, and not on a scroll inside the panel', async () => {
    const user = userEvent.setup();
    stubLayout(rect(40, 100, 32, 32), { width: 200, height: 150 });
    render(<Fixed />);
    const open = async () => {
      await user.click(switchToggle());
      expect(panelOf()).not.toBeNull();
      expect(switchToggle()).toHaveFocus();
    };

    await open();
    act(() => {
      (panelOf() as HTMLElement).dispatchEvent(new Event('scroll'));
    });
    expect(panelOf()).not.toBeNull();
    act(() => {
      window.dispatchEvent(new Event('scroll'));
    });
    expect(panelOf()).toBeNull();
    expect(switchToggle()).toHaveFocus();

    await open();
    act(() => {
      screen.getByTestId('scroller').dispatchEvent(new Event('scroll'));
    });
    expect(panelOf()).toBeNull();
    expect(switchToggle()).toHaveFocus();

    await open();
    act(() => {
      window.dispatchEvent(new Event('resize'));
    });
    expect(panelOf()).toBeNull();
    expect(switchToggle()).toHaveFocus();

    // Focus outside the panel with no focus move (to <body>): the panel stays open until the scroll,
    // and the close leaves focus where it was.
    await open();
    act(() => switchToggle().blur());
    expect(panelOf()).not.toBeNull();
    expect(document.activeElement).toBe(document.body);
    act(() => {
      window.dispatchEvent(new Event('scroll'));
    });
    expect(panelOf()).toBeNull();
    expect(document.activeElement).toBe(document.body);
  });

  it('the open panel follows a toggle that moves with no render of the menu, and closes when it leaves the window', async () => {
    const user = userEvent.setup();
    const size = { width: 200, height: 150 };
    stubLayout(rect(40, 100, 32, 32), size);
    render(<Fixed />);
    await user.click(switchToggle());
    expect((panelOf() as HTMLElement).style.left).toBe('40px');
    await user.tab();
    expect(screen.getByRole('button', { name: 'One' })).toHaveFocus();
    // A status read put "pinned" beside it.
    stubLayout(rect(70, 100, 32, 32), size);
    await waitFor(() => expect((panelOf() as HTMLElement).style.left).toBe('70px'));
    // The table was sorted again: its row is now at the window's foot, where the panel opens upward.
    stubLayout(rect(70, 760, 32, 32), size);
    await waitFor(() => expect(panelOf()).toHaveAttribute('data-placement', 'top'));
    expect((panelOf() as HTMLElement).style.bottom).toBe(`${812 - (760 - 2)}px`);
    expect((panelOf() as HTMLElement).style.visibility).toBe('');
    expect(screen.getByRole('button', { name: 'One' })).toHaveFocus();
    // Its row went below the window: closed, as a scroll closes it.
    stubLayout(rect(70, 900, 32, 32), size);
    await waitFor(() => expect(panelOf()).toBeNull());
    expect(switchToggle()).toHaveFocus();
  });

  it('a panel placed again is measured whole, past the room it had', async () => {
    const user = userEvent.setup();
    stubLayout(rect(40, 740, 32, 32), { width: 200, height: 150 });
    render(<Fixed />);
    await user.click(switchToggle());
    const panel = panelOf() as HTMLElement;
    // Its box is cut to 150 px, its content is 700.
    vi.spyOn(panel, 'scrollHeight', 'get').mockReturnValue(700);
    stubLayout(rect(40, 300, 32, 32), { width: 200, height: 150 });
    // Under the toggle there are 470 px, above it 290: below, scrolling inside.
    await waitFor(() => expect(panel).toHaveAttribute('data-placement', 'bottom'));
    stubLayout(rect(40, 420, 32, 32), { width: 200, height: 150 });
    // 350 px below would hold the box but not its content; 410 above is more.
    await waitFor(() => expect(panel).toHaveAttribute('data-placement', 'top'));
  });

  it('a scroll or resize close hands focus back to the toggle', async () => {
    const user = userEvent.setup();
    stubLayout(rect(40, 100, 32, 32), { width: 200, height: 150 });
    render(<Fixed />);
    for (const kind of ['scroll', 'resize']) {
      await user.click(switchToggle());
      await user.tab();
      await user.tab();
      expect(screen.getByRole('button', { name: 'Two' })).toHaveFocus();
      act(() => {
        window.dispatchEvent(new Event(kind));
      });
      expect(panelOf()).toBeNull();
      expect(switchToggle()).toHaveFocus();
    }
  });
});

/**
 * placement clamped: jsdom has no layout, so the menu's box (the panel's
 * containing block) is at boxLeft, boxWidth wide, the panel w wide, in a
 * window whose clientWidth is vw.
 */
function stubClamp(boxLeft: number, boxWidth: number, w: number, vw: number) {
  vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(vw);
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    // Where the panel is drawn does not matter: its place is worked out from the box.
    if (this.classList.contains('dropdown-menu')) return rect(0, 0, w, 100);
    if (this.classList.contains('dropdown')) return rect(boxLeft, 100, boxWidth, 32);
    return rect(0, 0, 0, 0);
  });
}

function Clamped({ align, before }: { align?: 'start' | 'end'; before?: string }) {
  return (
    <>
      {before}
      <Menu label="Switch" placement="clamped" {...(align === undefined ? {} : { align })}>
        {() => (
          <>
            <button type="button" className="dropdown-item">
              One
            </button>
            <button type="button" className="dropdown-item">
              Two
            </button>
          </>
        )}
      </Menu>
      <button type="button">Elsewhere</button>
    </>
  );
}

describe('Menu placement clamped', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('stays in the page (absolute, static popper) and where it fits, under its toggle', async () => {
    const user = userEvent.setup();
    stubClamp(40, 120, 240, 1200);
    render(<Clamped />);
    await user.click(switchToggle());
    const panel = panelOf() as HTMLElement;
    expect(panel).toHaveAttribute('data-bs-popper', 'static');
    expect(panel).not.toHaveAttribute('data-placement');
    expect(panel.style.position).toBe('');
    expect(panel.style.left).toBe('0px');
    expect(panel.style.right).toBe('auto');
  });

  it('shifts left to stay 8 px inside the window, and right past the left edge', async () => {
    const user = userEvent.setup();
    // A toggle near the right edge (the Now card's column at 1200 px): 1185 - 8 - 240 = 937.
    stubClamp(1100, 120, 240, 1185);
    const first = render(<Clamped />);
    await user.click(switchToggle());
    expect((panelOf() as HTMLElement).style.left).toBe(`${937 - 1100}px`);
    first.unmount();
    vi.restoreAllMocks();

    // align end near the left edge: 140 - 240 = -100, kept at 8.
    stubClamp(20, 120, 240, 375);
    const second = render(<Clamped align="end" />);
    await user.click(switchToggle());
    expect((panelOf() as HTMLElement).style.left).toBe(`${8 - 20}px`);
    second.unmount();
    vi.restoreAllMocks();

    // A window narrower than the panel keeps its left edge in view.
    stubClamp(100, 40, 240, 200);
    render(<Clamped />);
    await user.click(switchToggle());
    expect((panelOf() as HTMLElement).style.left).toBe(`${8 - 100}px`);
  });

  it('stays open on a scroll, as the page carries it, and is placed again on a resize', async () => {
    const user = userEvent.setup();
    stubClamp(1100, 120, 240, 1185);
    render(<Clamped />);
    await user.click(switchToggle());
    act(() => {
      window.dispatchEvent(new Event('scroll'));
    });
    expect(panelOf()).not.toBeNull();
    expect(switchToggle()).toHaveFocus();
    vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(1600);
    act(() => {
      window.dispatchEvent(new Event('resize'));
    });
    expect(panelOf()).not.toBeNull();
    expect((panelOf() as HTMLElement).style.left).toBe('0px');
  });

  it('is placed again when its toggle moves while it is open: the text beside it grew', async () => {
    const user = userEvent.setup();
    stubClamp(900, 120, 240, 1185);
    const { rerender } = render(<Clamped before="Input 2 of 2" />);
    await user.click(switchToggle());
    expect((panelOf() as HTMLElement).style.left).toBe('0px');
    stubClamp(1000, 120, 240, 1185);
    rerender(<Clamped before="Input 2 of 2 · pinned" />);
    expect((panelOf() as HTMLElement).style.left).toBe(`${937 - 1000}px`);
  });

  it('is placed again when the panel or the page changes size with no render', async () => {
    const seen: Element[] = [];
    let fire = () => {};
    const disconnect = vi.fn();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(cb: () => void) {
          fire = cb;
        }
        observe(el: Element) {
          seen.push(el);
        }
        disconnect = disconnect;
      },
    );
    try {
      const user = userEvent.setup();
      stubClamp(900, 120, 240, 1185);
      render(<Clamped />);
      await user.click(switchToggle());
      expect(seen).toEqual([panelOf(), document.documentElement]);
      // The panel's content grew to 300 px: 1185 - 8 - 300 = 877.
      stubClamp(900, 120, 300, 1185);
      act(() => fire());
      expect((panelOf() as HTMLElement).style.left).toBe(`${877 - 900}px`);
      await user.keyboard('{Escape}');
      expect(disconnect).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('its width does not follow its place: max-content, within the window', async () => {
    const user = userEvent.setup();
    stubClamp(1100, 120, 240, 1185);
    render(<Clamped />);
    await user.click(switchToggle());
    expect((panelOf() as HTMLElement).style.width).toBe('max-content');
    // Never wider than the window, less EDGE on each side.
    // (jsdom writes the calc() as -16px + 100vw.)
    expect((panelOf() as HTMLElement).style.maxWidth).toMatch(/^calc\((100vw - 16px|-16px \+ 100vw)\)$/);
  });
});
