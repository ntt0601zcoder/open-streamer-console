import type { JSX } from 'react';
import type { Status } from '../../api/queries';
import { redactText, redactUrl } from '../../lib/redact';
import { formatAgo, formatCount } from '../../ui/format';
import { formatKbps, hasStats, INPUT_STATE_WORD, lossText } from './stats';

/** Whether input i is drawn, and counted, as failed: retrying by its statistics, else (server v2.0.0) seen failing. */
function isDown(status: Status, i: number, failed: readonly number[]): boolean {
  const state = status.input_stats?.find((s) => s.index === i)?.state;
  return state === undefined ? i !== status.active_input && failed.includes(i) : state === 'backoff';
}

/** The words the dots stand for: which input is in use (and pinned, by hand) and the switches, or how many failed. */
export function inputWords(status: Status, failed: readonly number[]): string {
  const n = status.inputs.length;
  if (n === 0) return 'No inputs';
  const active = status.active_input;
  if (active >= 0 && active < n) {
    const s = status.input_switches;
    const pin = status.pinned_input === active ? ' · pinned' : '';
    return `Input ${active + 1} of ${n}${pin} · ${formatCount(s)} ${s === 1 ? 'switch' : 'switches'}`;
  }
  const f = status.inputs.filter((_, i) => isDown(status, i, failed)).length;
  return `No input in use · ${f} of ${n} failed`;
}

/**
 * Dot i's title, v1's input tooltip: which input and whether it is in use
 * or pinned, its state and rate, its URL (redacted), its packet loss when
 * measured, and its recent errors with their age at now (redacted). A
 * v2.0.0 status has no statistics: "Input 1: <url>", with ", failed" for an
 * input seen failing. The title is a convenience for the pointer; the
 * Inputs table holds the same facts for keyboard and touch.
 */
export function dotTitle(status: Status, i: number, failed: readonly number[], now: Date): string {
  const url = redactUrl(status.inputs[i] ?? '');
  const stat = hasStats(status) ? status.input_stats.find((s) => s.index === i) : undefined;
  if (stat === undefined) {
    const down = i !== status.active_input && failed.includes(i);
    return `Input ${i + 1}: ${url}${down ? ', failed' : ''}`;
  }
  const tags = [i === status.active_input ? 'in use' : '', status.pinned_input === i ? 'pinned' : ''].filter(
    (t) => t !== '',
  );
  const lines = [
    `Input ${i + 1}${tags.length > 0 ? ` (${tags.join(', ')})` : ''}`,
    `${INPUT_STATE_WORD[stat.state]}${stat.bitrate_kbps > 0 ? ` · ${formatKbps(stat.bitrate_kbps)}` : ''}`,
    url,
  ];
  if (stat.packet_loss !== undefined) lines.push(lossText(stat.packet_loss));
  if (stat.errors.length === 0) lines.push('No recent errors');
  else lines.push('Recent errors:', ...stat.errors.map((e) => `${formatAgo(e.at, now)}: ${redactText(e.message)}`));
  return lines.join('\n');
}

/**
 * One dot per input, drawn in CSS only: filled for the one in use, a ring
 * for the others, a red ring for one seen failing (health.ts). The words
 * beside them carry the meaning, and the group's name holds the same.
 * Each dot's title is dotTitle. With statistics (server v2.0.1) each dot
 * carries its input's state in data-state, and a retrying one is drawn as
 * failed.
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
  // Read at render: a status read re-renders the dots, which is when the errors' ages can change.
  const now = new Date();
  return (
    <span className={compact ? 'input-state input-state--compact' : 'input-state'}>
      {status.inputs.length > 0 && (
        <span className="input-dots" role="img" aria-label={words}>
          {status.inputs.map((_, i) => {
            return (
              <span
                // Inputs are positional: the index is the input's identity.
                // biome-ignore lint/suspicious/noArrayIndexKey: see above.
                key={i}
                className="input-dot"
                data-active={i === active ? 'true' : 'false'}
                data-failed={isDown(status, i, failed) ? '' : undefined}
                data-state={status.input_stats?.find((s) => s.index === i)?.state}
                title={dotTitle(status, i, failed, now)}
              />
            );
          })}
        </span>
      )}
      <span className="input-words">{words}</span>
    </span>
  );
}
