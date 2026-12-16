import { type HTMLAttributes, type ReactNode, useLayoutEffect, useRef, useState } from 'react';

/**
 * The box around a table, which scrolls sideways when the table is wider
 * than its card, so no table ever widens the page. While it does, it is a
 * group (no extra landmark) named label in the tab order, so a keyboard
 * can scroll it (WCAG 2.1.1; axe's scrollable-region-focusable). Once
 * measured to fit it carries data-fits: a plain box with no tab stop and
 * no clipping (ui.css), so its sticky header pins to the page. Until it is
 * measured it scrolls, the safe default.
 */
export function TableScroll({
  label,
  className = 'table-responsive table-wrap',
  children,
  ...rest
}: { label: string; className?: string; children: ReactNode } & Omit<
  HTMLAttributes<HTMLDivElement>,
  'className' | 'children' | 'tabIndex' | 'role'
>) {
  const box = useRef<HTMLDivElement>(null);
  /** null until measured. */
  const [scrolls, setScrolls] = useState<boolean | null>(null);

  useLayoutEffect(() => {
    const el = box.current;
    if (el === null || typeof ResizeObserver === 'undefined') return;
    const measure = () => setScrolls(el.scrollWidth > el.clientWidth + 1);
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    if (el.firstElementChild !== null) ro.observe(el.firstElementChild);
    measure();
    return () => ro.disconnect();
  }, []);

  return (
    <div
      ref={box}
      className={className}
      {...rest}
      {...(scrolls === true ? { tabIndex: 0, role: 'group', 'aria-label': label } : {})}
      {...(scrolls === false ? { 'data-fits': '' } : {})}
    >
      {children}
    </div>
  );
}
