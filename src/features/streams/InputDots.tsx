import type { JSX } from 'react';
import type { Status } from '../../api/queries';
import { redactUrl } from '../../lib/redact';
import { formatCount } from '../../ui/format';

/** The words the dots stand for: which input is in use and the switches, or how many failed. */
export function inputWords(status: Status, failed: readonly number[]): string {
  const n = status.inputs.length;
  if (n === 0) return 'No inputs';
  const active = status.active_input;
  if (active >= 0 && active < n) {
    const s = status.input_switches;
    return `Input ${active + 1} of ${n} · ${formatCount(s)} ${s === 1 ? 'switch' : 'switches'}`;
  }
  const f = failed.filter((i) => i >= 0 && i < n).length;
  return `No input in use · ${f} of ${n} failed`;
}

/**
 * One dot per input, drawn in CSS only: filled for the one in use, a ring
 * for the others, a red ring for one seen failing (health.ts). The words
 * beside them carry the meaning, and the group's name holds the same.
 * Each dot's title names its input, redacted.
 */
export function InputDots({
  status,
  failed,
  compact = false,
}: {
  status: Status;
  failed: readonly number[];
  compact?: boolean;
}): JSX.Element {
  const words = inputWords(status, failed);
  const active = status.active_input;
  return (
    <span className={compact ? 'input-state input-state--compact' : 'input-state'}>
      {status.inputs.length > 0 && (
        <span className="input-dots" role="img" aria-label={words}>
          {status.inputs.map((url, i) => {
            const down = i !== active && failed.includes(i);
            return (
              <span
                // Inputs are positional: the index is the input's identity.
                // biome-ignore lint/suspicious/noArrayIndexKey: see above.
                key={i}
                className="input-dot"
                data-active={i === active ? 'true' : 'false'}
                data-failed={down ? '' : undefined}
                title={`Input ${i + 1}: ${redactUrl(url)}${down ? ', failed' : ''}`}
              />
            );
          })}
        </span>
      )}
      <span className="input-words">{words}</span>
    </span>
  );
}
