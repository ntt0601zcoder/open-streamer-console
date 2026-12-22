import type { JSX } from 'react';
import type { Status } from '../../api/queries';
import { redactText, redactUrl } from '../../lib/redact';
import { formatCount } from '../../ui/format';

type StatusPush = NonNullable<Status['pushes']>[number];

const plural = (n: number, one: string, many: string) => `${formatCount(n)} ${n === 1 ? one : many}`;

const stateOf = (p: Pick<StatusPush, 'state'>) =>
  p.state === '' ? 'not running' : p.state === 'disabled' ? 'switched off' : p.state;

/** The name of a push target for people: its own, redacted, or "Push 2" by its place i. */
export const pushName = (name: string | undefined, i: number) =>
  (name ?? '') === '' ? `Push ${i + 1}` : redactText(name ?? '');

/** A push's state and counts in words; one that is switched off, or has no status, has a state only. */
export const pushCounts = (p: Pick<StatusPush, 'state'> & Partial<StatusPush>) =>
  p.state === 'disabled' || p.connects === undefined || p.failures === undefined
    ? stateOf(p)
    : [stateOf(p), plural(p.connects, 'connect', 'connects'), plural(p.failures, 'failure', 'failures')].join(' · ');

/** One push in words: its target (redacted), state, connects and failures. */
const pushLine = (p: StatusPush) => `${redactUrl(p.target)} · ${pushCounts(p)}`;

/**
 * The state of each push, from Status.pushes. In a list row (compact) a
 * chip per push, "Push 2: backoff · 3 failures" or, by its name (server
 * v2.0.1), "YouTube: switched off", with the target, the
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
          const word = `: ${state}${p.failures > 0 ? ` · ${plural(p.failures, 'failure', 'failures')}` : ''}`;
          const err = p.last_error !== undefined && p.last_error !== '' ? redactText(p.last_error) : '';
          const detail = `${pushLine(p)}${err === '' ? '' : `. Last error: ${err}`}`;
          return (
            <span key={p.id} className="badge os-chip push-chip" data-state={p.state} title={detail}>
              <span className="push-word">
                <bdi>{pushName(p.name, i)}</bdi>
                <span>{word}</span>
              </span>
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
          {` · ${pushCounts(p)}`}
          {p.last_error !== undefined && p.last_error !== '' && (
            <span className="text-secondary push-error">{redactText(p.last_error)}</span>
          )}
        </li>
      ))}
    </ul>
  );
}
