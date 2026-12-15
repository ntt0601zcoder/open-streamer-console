import { type KeyboardEvent, useId, useRef } from 'react';
import { Icon } from './icons';

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  disabled?: boolean;
}

const NEXT = new Set(['ArrowRight', 'ArrowDown']);
const PREV = new Set(['ArrowLeft', 'ArrowUp']);

/**
 * A choice of one, drawn as Tabler's segmented control and built as the
 * APG radio group: one tab stop (the chosen option), arrows move and
 * select, wrapping and skipping disabled options, Home and End go to the
 * ends. An error is shown under it as Field shows one, and describes the
 * group.
 */
export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
  className,
  error,
}: {
  label: string;
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange(v: T): void;
  className?: string;
  error?: string;
}) {
  const errId = useId();
  const refs = useRef(new Map<T, HTMLButtonElement>());
  const enabled = options.filter((o) => o.disabled !== true);
  // With the value gone (or disabled), the first enabled option keeps the group reachable.
  const stop = enabled.some((o) => o.value === value) ? value : enabled[0]?.value;

  const move = (v: T) => {
    if (v !== value) onChange(v);
    refs.current.get(v)?.focus();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (enabled.length === 0) return;
    const i = enabled.findIndex((o) => o.value === stop);
    let next: SegmentedOption<T> | undefined;
    if (NEXT.has(e.key)) next = enabled[(i + 1) % enabled.length];
    else if (PREV.has(e.key)) next = enabled[(i - 1 + enabled.length) % enabled.length];
    else if (e.key === 'Home') next = enabled[0];
    else if (e.key === 'End') next = enabled[enabled.length - 1];
    if (next === undefined) return;
    e.preventDefault();
    move(next.value);
  };

  const group = (
    <div
      className={className === undefined ? 'nav nav-segmented' : `nav nav-segmented ${className}`}
      role="radiogroup"
      aria-label={label}
      aria-describedby={error === undefined ? undefined : errId}
      aria-invalid={error === undefined ? undefined : true}
      onKeyDown={onKeyDown}
    >
      {options.map((o) => {
        const on = o.value === value;
        return (
          // biome-ignore lint/a11y/useSemanticElements: Tabler's segmented control is buttons; the APG radio group gives them the radio role, with its roving focus.
          <button
            key={o.value}
            ref={(el) => {
              if (el === null) refs.current.delete(o.value);
              else refs.current.set(o.value, el);
            }}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={o.value === stop ? 0 : -1}
            disabled={o.disabled}
            className={on ? 'nav-link active' : 'nav-link'}
            onClick={() => move(o.value)}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
  if (error === undefined) return group;
  return (
    <div className="segmented-field" data-invalid>
      {group}
      <p className="field-error" id={errId}>
        <Icon name="warn" size={14} />
        {error}
      </p>
    </div>
  );
}
