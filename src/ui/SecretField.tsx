import { useEffect, useId, useRef, useState } from 'react';
import { MASK } from '../lib/redact';
import { Button } from './Button';

/**
 * A secret the server masks (R-CN13). Untouched it shows xxxxx and sends
 * xxxxx back, which the server reads as "keep the stored value". Replace
 * empties it for typing; Keep restores the mask. A secret that was never
 * set is a plain password field.
 */
export function SecretField({
  label,
  value,
  onChange,
  hint,
}: {
  label: string;
  value: string;
  onChange(v: string): void;
  hint?: string;
}) {
  const id = useId();
  const [stored] = useState(value === MASK);
  const [replacing, setReplacing] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const replaceBtn = useRef<HTMLButtonElement>(null);
  const moved = useRef(false);
  const masked = stored && !replacing;

  useEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    if (replacing) input.current?.focus();
    else replaceBtn.current?.focus();
  }, [replacing]);

  const replace = () => {
    moved.current = true;
    setReplacing(true);
    onChange('');
  };
  const keep = () => {
    moved.current = true;
    setReplacing(false);
    onChange(MASK);
  };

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
          aria-describedby={hint === undefined ? undefined : `${id}-hint`}
          value={masked ? MASK : value}
          onChange={(e) => onChange(e.target.value)}
        />
        {stored &&
          (masked ? (
            <Button ref={replaceBtn} onClick={replace}>
              Replace
            </Button>
          ) : (
            <Button variant="quiet" onClick={keep}>
              Keep
            </Button>
          ))}
      </div>
      {hint !== undefined && (
        <p className="field-hint" id={`${id}-hint`}>
          {hint}
        </p>
      )}
    </div>
  );
}
