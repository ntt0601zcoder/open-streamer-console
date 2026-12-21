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
 * placement 'fixed' (for a menu inside a table, whose wrapper clips, or
 * one whose toggle may sit near the window's edge) places the open panel
 * with position: fixed from the toggle's box: below it, or above it near
 * the viewport's foot (data-placement="top", its foot held to the toggle),
 * kept 8 px inside the viewport, scrolling inside when neither side has
 * the room. It
 * closes on a resize and on any scroll outside the panel, rather than
 * following it; focus goes back to the toggle when it was in the panel, so
 * it never drops to <body>, and stays put otherwise.
 *
 * placement 'clamped' (for a menu in the page, such as the stream page's
 * Now card, whose toggle may sit near the window's edge) keeps today's
 * absolutely placed panel, which the page's scroll carries and never
 * closes, and moves it sideways from the toggle's place to stay 8 px
 * inside the window, so it never widens the page. It is placed again on a
 * resize.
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

  // Fixed: measured before paint, each time it opens.
  useLayoutEffect(() => {
    if (!open || !fixed) {
      setPlace(null);
      return;
    }
    const t = toggle.current?.getBoundingClientRect();
    const m = panel.current?.getBoundingClientRect();
    if (t === undefined || m === undefined) return;
    setPlace(placeOf(t, m, p.align ?? 'start', window.innerWidth, window.innerHeight));
  }, [open, fixed, p.align]);

  // Clamped: its left within the box, measured before paint each time it opens, and on a resize.
  useLayoutEffect(() => {
    if (!open || !clamped) {
      setShift(null);
      return;
    }
    const measure = () => {
      const b = box.current?.getBoundingClientRect();
      const m = panel.current?.getBoundingClientRect();
      if (b === undefined || m === undefined) return;
      setShift(shiftOf(b, m.width, p.align ?? 'start', document.documentElement.clientWidth));
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [open, clamped, p.align]);

  useEffect(() => {
    if (!open || !fixed) return;
    const shut = () => close(panel.current?.contains(document.activeElement) === true);
    const scrolled = (e: Event) => {
      if (e.target instanceof Node && panel.current?.contains(e.target)) return;
      shut();
    };
    window.addEventListener('scroll', scrolled, true);
    window.addEventListener('resize', shut);
    return () => {
      window.removeEventListener('scroll', scrolled, true);
      window.removeEventListener('resize', shut);
    };
  }, [open, fixed, close]);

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
          style={fixed ? styleOf(place) : clamped && shift !== null ? { left: shift, right: 'auto' } : undefined}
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
type Place = { left: number; maxHeight?: number } & ({ up: false; top: number } | { up: true; bottom: number });

/** The viewport margin a fixed panel keeps, and its gap from the toggle. */
const EDGE = 8;
const GAP = 2;

/**
 * A fixed panel's place from the toggle's box t and the panel's size m in a
 * vw×vh viewport: below the toggle when it fits; else on the side with more
 * room, with max-height that room when it fits neither.
 */
function placeOf(t: DOMRect, m: DOMRect, align: 'start' | 'end', vw: number, vh: number): Place {
  const wanted = align === 'end' ? t.right - m.width : t.left;
  const left = Math.max(EDGE, Math.min(wanted, vw - EDGE - m.width));
  const below = vh - EDGE - (t.bottom + GAP);
  const above = t.top - GAP - EDGE;
  if (m.height <= below || below >= above) {
    return m.height <= below
      ? { top: t.bottom + GAP, left, up: false }
      : { top: t.bottom + GAP, left, maxHeight: below, up: false };
  }
  const bottom = vh - (t.top - GAP);
  return m.height <= above ? { bottom, left, up: true } : { bottom, left, maxHeight: above, up: true };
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

/** The inline style of a fixed panel: hidden until placed, so it never shows at the wrong place. */
function styleOf(place: Place | null): CSSProperties {
  const base: CSSProperties = { position: 'fixed', margin: 0, right: 'auto', bottom: 'auto' };
  if (place === null) return { ...base, top: 0, left: 0, visibility: 'hidden' };
  return {
    ...base,
    ...(place.up ? { top: 'auto', bottom: place.bottom } : { top: place.top }),
    left: place.left,
    ...(place.maxHeight === undefined ? {} : { maxHeight: Math.max(0, place.maxHeight), overflowY: 'auto' }),
  };
}
