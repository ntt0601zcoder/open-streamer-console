import {
  type CSSProperties,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { Icon, type IconName } from './icons';

/**
 * A dropdown in Tabler's markup: the navbar's groups and the user menu.
 * It is a disclosure, not an ARIA menu (P-10: no popover attribute), so
 * Tab walks through its items in order. Esc closes it and focuses the
 * toggle; a pointerdown outside or focus leaving it closes it too. The
 * panel exists only while open and carries data-bs-popper="static", which
 * turns on Tabler's placement rules without Popper.
 *
 * children gets close; close(true) also focuses the toggle, for an item
 * that opens a dialog, so the dialog returns focus there.
 *
 * placement 'fixed' (for a menu inside a table, whose wrapper would clip
 * an absolute panel) places the open panel with position: fixed from the
 * toggle's box: below it, or above it near the viewport's foot
 * (data-placement="top", its foot held to the toggle), kept 8 px inside
 * the viewport and never taller than its side's room, scrolling inside
 * past that. It closes on a resize and on any scroll outside the panel,
 * rather than following it; focus goes back to the toggle when it was in
 * the panel, so it never drops to <body>, and stays put otherwise. While
 * open it is placed again when its toggle moves for another reason (text
 * beside it grew, a banner came, the table was sorted again), so it never
 * sits beside another row, and closes when the toggle leaves the window.
 *
 * placement 'clamped' (for a menu in the page that nothing clips but whose
 * toggle may sit near the window's side, such as the stream page's Now
 * card) keeps the default's absolute panel, which the page's scroll
 * carries and never closes, and moves it sideways from the toggle's place
 * to stay 8 px inside the window, so it never widens the page. While open
 * it is placed again whenever the menu renders (a status read may move the
 * toggle), and when the panel, the page or the window changes size.
 */
export function Menu(p: {
  label: ReactNode;
  ariaLabel?: string;
  icon?: IconName;
  className?: string;
  toggleClassName?: string;
  align?: 'start' | 'end';
  current?: boolean;
  placement?: 'static' | 'fixed' | 'clamped';
  children(close: (focusToggle?: boolean) => void): ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const fixed = p.placement === 'fixed';
  const clamped = p.placement === 'clamped';
  const [place, setPlace] = useState<Place | null>(null);
  // The viewport's foot, as placeOf measured it when the panel opened; a resize closes the panel.
  const foot = useRef(0);
  const [shift, setShift] = useState<number | null>(null);

  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      if (e.target instanceof Node && box.current?.contains(e.target)) return;
      setOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);

  const close = useCallback((focusToggle = false) => {
    setOpen(false);
    if (focusToggle) toggle.current?.focus();
  }, []);

  const align = p.align ?? 'start';
  // Fixed: measured before paint, each time it opens.
  useLayoutEffect(() => {
    if (!open || !fixed) {
      setPlace(null);
      return;
    }
    const t = toggle.current?.getBoundingClientRect();
    const m = panel.current?.getBoundingClientRect();
    if (t === undefined || m === undefined) return;
    foot.current = m.bottom;
    setPlace(placeOf(t, m, foot.current, align, document.documentElement.clientWidth));
  }, [open, fixed, align]);

  const clamp = useCallback(() => {
    const b = box.current?.getBoundingClientRect();
    const m = panel.current?.getBoundingClientRect();
    if (b === undefined || m === undefined) return;
    setShift(shiftOf(b, m.width, align, document.documentElement.clientWidth));
  }, [align]);

  // Clamped: its left within the box, measured before paint on every render while open, as what
  // re-rendered the menu may have moved its toggle. The same left again renders nothing more.
  useLayoutEffect(() => {
    if (open && clamped) clamp();
  });

  // And when a size changes with no render of the menu.
  useLayoutEffect(() => {
    if (!open || !clamped) return;
    window.addEventListener('resize', clamp);
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(clamp);
    if (panel.current !== null) ro?.observe(panel.current);
    ro?.observe(document.documentElement);
    return () => {
      window.removeEventListener('resize', clamp);
      ro?.disconnect();
    };
  }, [open, clamped, clamp]);

  useEffect(() => {
    if (!open || !fixed) return;
    const shut = () => close(panel.current?.contains(document.activeElement) === true);
    const scrolled = (e: Event) => {
      if (e.target instanceof Node && panel.current?.contains(e.target)) return;
      shut();
    };
    window.addEventListener('scroll', scrolled, true);
    window.addEventListener('resize', shut);
    // Nothing tells of an element that only moved (a memoised row does not render), so the toggle's
    // box is read once a frame, while a menu is open and its tab shows.
    let was = toggle.current?.getBoundingClientRect();
    const watch = () => {
      frame = requestAnimationFrame(watch);
      const t = toggle.current?.getBoundingClientRect();
      const el = panel.current;
      if (t === undefined || el === null || (t.left === was?.left && t.top === was.top && t.width === was.width))
        return;
      was = t;
      if (t.bottom <= 0 || t.top >= foot.current) {
        shut();
        return;
      }
      // Its box may be cut to the room it had: its content says how tall it wants to be.
      const m = el.getBoundingClientRect();
      const height = Math.max(m.height, el.scrollHeight + el.offsetHeight - el.clientHeight);
      setPlace(placeOf(t, { width: m.width, height }, foot.current, align, document.documentElement.clientWidth));
    };
    let frame = requestAnimationFrame(watch);
    return () => {
      window.removeEventListener('scroll', scrolled, true);
      window.removeEventListener('resize', shut);
      cancelAnimationFrame(frame);
    };
  }, [open, fixed, align, close]);

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the box only closes its own disclosure on Esc or when focus leaves it; its toggle and items are the controls.
    <div
      className={p.className === undefined ? 'dropdown' : `dropdown ${p.className}`}
      ref={box}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && open) {
          e.preventDefault();
          close(true);
        }
      }}
      onBlur={(e) => {
        // Focus left the box (Tab past the end); a click outside is handled above.
        if (
          open &&
          e.relatedTarget !== null &&
          !(e.relatedTarget instanceof Node && box.current?.contains(e.relatedTarget))
        )
          setOpen(false);
      }}
    >
      <button
        ref={toggle}
        type="button"
        className={p.toggleClassName === undefined ? 'dropdown-toggle' : `dropdown-toggle ${p.toggleClassName}`}
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={p.ariaLabel}
        aria-current={p.current === true ? 'true' : undefined}
        onClick={() => setOpen((o) => !o)}
      >
        {p.icon !== undefined && <Icon name={p.icon} />}
        {p.label}
      </button>
      {open && (
        <div
          id={panelId}
          ref={panel}
          className={p.align === 'end' ? 'dropdown-menu dropdown-menu-end show' : 'dropdown-menu show'}
          data-bs-popper="static"
          data-placement={fixed && place !== null ? (place.up ? 'top' : 'bottom') : undefined}
          style={fixed ? styleOf(place) : clamped ? clampedStyle(shift) : undefined}
        >
          {p.children(close)}
        </div>
      )}
    </div>
  );
}

/**
 * Where a fixed panel goes: its left, the room it may take, and its top
 * (below the toggle) or its bottom (above it, up: the distance from the
 * viewport's foot, so content that grows while open grows away from the
 * toggle, never over it).
 */
type Place = { left: number; maxHeight: number } & ({ up: false; top: number } | { up: true; bottom: number });

/** The viewport margin a fixed panel keeps, and its gap from the toggle. */
const EDGE = 8;
const GAP = 2;

/**
 * A fixed panel's place from the toggle's box t and the panel's own size m,
 * in a viewport vw wide whose foot is at foot: below the toggle when it
 * fits, else on the side with more room. max-height is always that side's
 * room, as the content may grow while open. foot is the bottom of the panel
 * measured on the viewport's foot (styleOf(null)), so it is where CSS bottom
 * counts from; innerHeight would be off by a horizontal scrollbar, and
 * clientHeight by a phone's address bar.
 */
function placeOf(
  t: DOMRect,
  m: { width: number; height: number },
  foot: number,
  align: 'start' | 'end',
  vw: number,
): Place {
  const wanted = align === 'end' ? t.right - m.width : t.left;
  const left = Math.max(EDGE, Math.min(wanted, vw - EDGE - m.width));
  const below = foot - EDGE - (t.bottom + GAP);
  const above = t.top - GAP - EDGE;
  return m.height <= below || below >= above
    ? { top: t.bottom + GAP, left, maxHeight: below, up: false }
    : { bottom: foot - (t.top - GAP), left, maxHeight: above, up: true };
}

/**
 * A clamped panel's left within its box b (its containing block), the
 * panel w wide in a window vw wide: where align puts it, moved to stay
 * EDGE inside the window; its left edge wins when the window is narrower.
 */
function shiftOf(b: DOMRect, w: number, align: 'start' | 'end', vw: number): number {
  const wanted = align === 'end' ? b.right - w : b.left;
  return Math.max(EDGE, Math.min(wanted, vw - EDGE - w)) - b.left;
}

/**
 * The inline style of a clamped panel. Its width is its content's, within
 * the window: shrink-to-fit would follow its left, so each placement would
 * change the width it was worked out from.
 */
function clampedStyle(shift: number | null): CSSProperties {
  const base: CSSProperties = { width: 'max-content', maxWidth: `calc(100vw - ${2 * EDGE}px)` };
  return shift === null ? base : { ...base, left: shift, right: 'auto' };
}

/** The inline style of a fixed panel: hidden on the viewport's foot until placed, so it never shows at the wrong place. */
function styleOf(place: Place | null): CSSProperties {
  const base: CSSProperties = { position: 'fixed', margin: 0, right: 'auto' };
  if (place === null) return { ...base, top: 'auto', bottom: 0, left: 0, visibility: 'hidden' };
  return {
    ...base,
    ...(place.up ? { top: 'auto', bottom: place.bottom } : { top: place.top, bottom: 'auto' }),
    left: place.left,
    maxHeight: Math.max(0, place.maxHeight),
    overflowY: 'auto',
  };
}
