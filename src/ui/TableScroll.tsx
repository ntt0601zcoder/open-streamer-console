import { type HTMLAttributes, type ReactNode, useLayoutEffect, useRef, useState } from 'react';

/**
 * The box around a table, which scrolls sideways when the table is wider
 * than its card (ui.css, at every width). While it does, it is a group (no
 * extra landmark) named label in the tab order, so a keyboard can scroll it (WCAG 2.1.1;
 * axe's scrollable-region-focusable); while the table fits it is a plain
 * box, with no extra tab stop.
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
  const [scrolls, setScrolls] = useState(false);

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
      {...(scrolls ? { tabIndex: 0, role: 'group', 'aria-label': label } : {})}
    >
      {children}
    </div>
  );
}
