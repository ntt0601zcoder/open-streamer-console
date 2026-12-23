import { type KeyboardEvent, type ReactNode, useId, useRef, useState } from 'react';

export interface Tab {
  id: string;
  label: string;
  panel: ReactNode;
}

/**
 * ARIA tabs (R-CN14: our own) in Tabler's nav-tabs markup. One tab stop; arrows, Home and End move
 * and select (automatic activation). Only the selected panel is rendered.
 * Controlled with selected and onSelect, or on its own.
 */
export function Tabs({
  label,
  tabs,
  selected,
  onSelect,
  inCard = false,
}: {
  label: string;
  tabs: Tab[];
  selected?: string;
  onSelect?(id: string): void;
  /** In a card: Tabler's card-header-tabs, inside a .card-header. */
  inCard?: boolean;
}) {
  const base = useId();
  const [own, setOwn] = useState(tabs[0]?.id ?? '');
  const current = selected ?? own;
  const refs = useRef(new Map<string, HTMLButtonElement>());

  const choose = (id: string, focus: boolean) => {
    if (selected === undefined) setOwn(id);
    onSelect?.(id);
    if (focus) refs.current.get(id)?.focus();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    const i = tabs.findIndex((t) => t.id === current);
    let next = -1;
    if (e.key === 'ArrowRight') next = (i + 1) % tabs.length;
    else if (e.key === 'ArrowLeft') next = (i - 1 + tabs.length) % tabs.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = tabs.length - 1;
    const t = tabs[next];
    if (t === undefined) return;
    e.preventDefault();
    choose(t.id, true);
  };

  const active = tabs.find((t) => t.id === current) ?? tabs[0];
  const tablist = (
    <div
      className={inCard ? 'nav nav-tabs card-header-tabs tablist' : 'nav nav-tabs tablist'}
      role="tablist"
      aria-label={label}
      onKeyDown={onKeyDown}
    >
      {tabs.map((t) => {
        const on = t.id === active?.id;
        return (
          <button
            key={t.id}
            ref={(el) => {
              if (el === null) refs.current.delete(t.id);
              else refs.current.set(t.id, el);
            }}
            type="button"
            role="tab"
            id={`${base}-tab-${t.id}`}
            aria-selected={on}
            // Only the selected panel exists, so only its tab points at one.
            aria-controls={on ? `${base}-panel-${t.id}` : undefined}
            tabIndex={on ? 0 : -1}
            className={on ? 'nav-link active' : 'nav-link'}
            onClick={() => choose(t.id, false)}
          >
            {t.label}
          </button>
        );
      })}
    </div>
  );
  return (
    <div className="tabs">
      {inCard ? <div className="card-header">{tablist}</div> : tablist}
      {active !== undefined && (
        <div
          className="tabpanel"
          role="tabpanel"
          id={`${base}-panel-${active.id}`}
          aria-labelledby={`${base}-tab-${active.id}`}
          // biome-ignore lint/a11y/noNoninteractiveTabindex: the APG tabs pattern makes a panel a tab stop.
          tabIndex={0}
        >
          {active.panel}
        </div>
      )}
    </div>
  );
}
