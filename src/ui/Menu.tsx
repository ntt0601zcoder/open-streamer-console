import { type ReactNode, useCallback, useEffect, useId, useRef, useState } from 'react';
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
 */
export function Menu(p: {
  label: ReactNode;
  ariaLabel?: string;
  icon?: IconName;
  className?: string;
  toggleClassName?: string;
  align?: 'start' | 'end';
  current?: boolean;
  children(close: (focusToggle?: boolean) => void): ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const panelId = useId();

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
          className={p.align === 'end' ? 'dropdown-menu dropdown-menu-end show' : 'dropdown-menu show'}
          data-bs-popper="static"
        >
          {p.children(close)}
        </div>
      )}
    </div>
  );
}
