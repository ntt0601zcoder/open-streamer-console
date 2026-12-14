import { useEffect, useId, useReducer, useRef } from 'react';
import { MASK } from '../lib/redact';
import { Button } from './Button';

/**
 * A secret the server masks (R-CN13), as a controlled field: what it
 * shows follows value, whichever control changed it (the form, the JSON
 * beside it, a discard, a save), and it keeps no state about the value.
 *
 * - value xxxxx shows read-only text with Replace: sent back, xxxxx is
 *   read by the server as "keep the stored value".
 * - Any other value is a password field holding it.
 * - stored says the server holds a value the mask stands for; then Keep,
 *   shown while the value is not the mask, puts the mask back.
 *
 * So that a value that begins with xxxxx can be typed key by key, the
 * field stays a password field while it is being typed (from its own
 * input until it loses focus, or the value changes from outside while it
 * is not focused). xxxxx alone is still the mask, and the hint says so.
 */
export function SecretField({
  label,
  value,
  onChange,
  stored,
  hint,
}: {
  label: string;
  value: string;
  onChange(v: string): void;
  stored: boolean;
  hint?: string;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const replaceBtn = useRef<HTMLButtonElement>(null);
  // A click's render, so a click whose onChange the parent ignores still settles moveFocus.
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  const typing = useRef(false);
  const moveFocus = useRef<'input' | 'replace' | null>(null);
  const seen = useRef(value);
  if (seen.current !== value) {
    seen.current = value;
    if (typeof document !== 'undefined' && document.activeElement !== input.current) typing.current = false;
  }
  const masked = value === MASK && !typing.current;

  // After every render: move focus where the click meant it to go if the display now matches, then forget the click.
  useEffect(() => {
    const want = moveFocus.current;
    moveFocus.current = null;
    if (want === 'input' && !masked) input.current?.focus();
    else if (want === 'replace' && masked) replaceBtn.current?.focus();
  });

  const replace = () => {
    typing.current = false;
    moveFocus.current = 'input';
    rerender();
    onChange('');
  };
  const keep = () => {
    typing.current = false;
    moveFocus.current = 'replace';
    rerender();
    onChange(MASK);
  };

  const maskTyped = typing.current && value === MASK;
  const describedBy = [hint === undefined ? '' : `${id}-hint`, maskTyped ? `${id}-mask` : ''].filter(Boolean).join(' ');

  return (
    <div className="field">
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      <div className="secret">
        <input
          ref={input}
          id={id}
          className="input input--mono"
          type={masked ? 'text' : 'password'}
          readOnly={masked}
          autoComplete="new-password"
          spellCheck={false}
          aria-describedby={describedBy === '' ? undefined : describedBy}
          value={value}
          onChange={(e) => {
            typing.current = true;
            onChange(e.target.value);
          }}
          onBlur={() => {
            if (!typing.current) return;
            typing.current = false;
            rerender();
          }}
        />
        {masked ? (
          <Button ref={replaceBtn} onClick={replace}>
            Replace
          </Button>
        ) : (
          stored && (
            <Button variant="quiet" onClick={keep}>
              Keep
            </Button>
          )
        )}
      </div>
      {hint !== undefined && (
        <p className="field-hint" id={`${id}-hint`}>
          {hint}
        </p>
      )}
      {maskTyped && (
        <p className="field-hint" id={`${id}-mask`}>
          xxxxx alone keeps the stored value.
        </p>
      )}
    </div>
  );
}
