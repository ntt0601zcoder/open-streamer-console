import type { JSX } from 'react';
import type { Status } from '../../api/queries';
import { redactText, redactUrl } from '../../lib/redact';
import { formatCount } from '../../ui/format';

type StatusPush = NonNullable<Status['pushes']>[number];

const plural = (n: number, one: string, many: string) => `${formatCount(n)} ${n === 1 ? one : many}`;

const stateOf = (p: StatusPush) => (p.state === '' ? 'not running' : p.state);

/** A push's state and counts in words. */
const countsOf = (p: StatusPush) =>
  [stateOf(p), plural(p.connects, 'connect', 'connects'), plural(p.failures, 'failure', 'failures')].join(' · ');

/** One push in words: its target (redacted), state, connects and failures. */
const pushLine = (p: StatusPush) => `${redactUrl(p.target)} · ${countsOf(p)}`;

/**
 * The state of each push, from Status.pushes. In a list row (compact) a
 * chip per push, "Push 2: backoff · 3 failures", with the target, the
 * counts and the last error (all redacted) in title and in hidden text.
 * Elsewhere one line per push with its last error under it. Nothing
 * without pushes.
 */
export function PushStates({ status, compact = false }: { status: Status; compact?: boolean }): JSX.Element | null {
  const pushes = status.pushes ?? [];
  if (pushes.length === 0) return null;
  if (compact)
    return (
      <span className="push-chips">
        {pushes.map((p, i) => {
          const state = stateOf(p);
          const word = `Push ${i + 1}: ${state}${p.failures > 0 ? ` · ${plural(p.failures, 'failure', 'failures')}` : ''}`;
          const err = p.last_error !== undefined && p.last_error !== '' ? redactText(p.last_error) : '';
          const detail = `${pushLine(p)}${err === '' ? '' : `. Last error: ${err}`}`;
          return (
            <span key={p.id} className="badge os-chip push-chip" data-state={state} title={detail}>
              <span className="push-word">{word}</span>
              <span className="visually-hidden">{`: ${detail}`}</span>
            </span>
          );
        })}
      </span>
    );
  return (
    <ul className="push-states">
      {pushes.map((p) => (
        <li key={p.id}>
          <span className="font-monospace">{redactUrl(p.target)}</span>
          {` · ${countsOf(p)}`}
          {p.last_error !== undefined && p.last_error !== '' && (
            <span className="text-secondary push-error">{redactText(p.last_error)}</span>
          )}
        </li>
      ))}
    </ul>
  );
}
