import { useMemo } from 'react';
import type { Status } from '../../api/queries';
import { useSession } from '../../api/queries';
import { redactText } from '../../lib/redact';
import { hasStats, noteGeneration, type SeenGeneration } from './stats';

/**
 * A stream's health as the console reads it from the v2.0.0 Status alone
 * (Task 8a, the user's request of 2026-12-15): where the last error came
 * from, which inputs were seen failing, and the two labels the console
 * derives, Exhausted and Degraded. No other API is read. With server
 * v2.0.1's per-input state, the memory tells which idle inputs failed
 * (failedOf).
 */

/** The server's last_error prefixes (internal/stream/status.go), in the words the console uses. */
const PARTS: readonly [string, string][] = [
  ['inputs: ', 'Inputs'],
  ['watermark: ', 'Watermark'],
  ['transcoder: ', 'Transcoder'],
  ['thumbnailer: ', 'Thumbnailer'],
  ['dvr: ', 'Recording (DVR)'],
  ['build: ', 'Start'],
];

const INPUT_N = /^input (\d+): /;

/** The input index a last error names ("input N: ", from 0), or null. */
export function inputOf(lastError: string | undefined): number | null {
  const m = INPUT_N.exec(lastError ?? '');
  return m === null ? null : Number(m[1]);
}

/**
 * Where lastError came from, and the rest of it redacted (the server has
 * redacted it already; the console redacts every message it shows).
 * "input N: " is Input N+1, as the console numbers inputs everywhere; an
 * unknown prefix has no part, and the whole text shows.
 */
export function partOf(lastError: string): { part: string | null; text: string } {
  const m = INPUT_N.exec(lastError);
  if (m !== null) return { part: `Input ${Number(m[1]) + 1}`, text: redactText(lastError.slice(m[0].length)) };
  for (const [prefix, part] of PARTS)
    if (lastError.startsWith(prefix)) return { part, text: redactText(lastError.slice(prefix.length)) };
  return { part: null, text: redactText(lastError) };
}

/**
 * What the console has seen of a stream's inputs failing: inputs is
 * status.inputs joined by \n (redacted URLs); at is the time of the latest
 * read noted (a query's dataUpdatedAt), when the caller gave one, and
 * generation is then when it first saw the running one (stats.ts). good is
 * by input (server v2.0.1): the time of its newest error when it was last
 * seen delivering, '' when it had none.
 */
export interface InputMemo {
  inputs: string;
  failed: readonly number[];
  at?: number;
  generation?: SeenGeneration;
  good?: Readonly<Record<number, string>>;
}

/** good after one more read of s: an input that delivers (in use, or standby) leaves its errors behind it. The same object when nothing moved. */
function noteGood(good: InputMemo['good'], s: Status): InputMemo['good'] {
  let next = good;
  for (const i of s.input_stats ?? []) {
    if (i.state !== 'active' && i.state !== 'standby') continue;
    const at = i.errors.at(-1)?.at ?? '';
    if (next?.[i.index] !== at) next = { ...next, [i.index]: at };
  }
  return next;
}

/**
 * The memo after one more read of s, made at time at (a query's
 * dataUpdatedAt). A read older than the last one noted changes nothing: a
 * cached read shown again on remount must not undo what later reads saw.
 * The memo starts again when there is none, when the inputs changed, or
 * when an input is in use; then the input that s.last_error names (when it
 * is one of s.inputs) is added once, unless it is the input in use. The
 * server keeps an input's error after that input recovers, so while it is
 * in use its error is old news; the input a failover left (another index)
 * is kept, so a backup that then fails makes the stream Exhausted at that
 * read. The same read twice gives the same memo, so this may run in
 * render.
 */
export function noteStatus(memo: InputMemo | undefined, s: Status, at?: number): InputMemo {
  if (memo?.at !== undefined && at !== undefined && at < memo.at) return memo;
  const inputs = s.inputs.join('\n');
  const when = at ?? memo?.at;
  let next: InputMemo =
    memo === undefined || memo.inputs !== inputs || s.active_input >= 0 ? { inputs, failed: [] } : memo;
  const n = inputOf(s.last_error);
  if (n !== null && n < s.inputs.length && n !== s.active_input && !next.failed.includes(n))
    next = { inputs, failed: [...next.failed, n] };
  if (when !== undefined && next.at !== when) next = { ...next, at: when };
  const generation = at === undefined ? memo?.generation : noteGeneration(memo?.generation, s, at);
  if (generation !== undefined && next.generation !== generation) next = { ...next, generation };
  const good = noteGood(memo?.inputs === inputs ? memo.good : undefined, s);
  if (good !== undefined && next.good !== good) next = { ...next, good };
  return memo !== undefined && sameMemo(memo, next) ? memo : next;
}

function sameMemo(a: InputMemo, b: InputMemo): boolean {
  return (
    a.inputs === b.inputs &&
    a.at === b.at &&
    a.generation === b.generation &&
    a.good === b.good &&
    a.failed.length === b.failed.length &&
    a.failed.every((v, i) => v === b.failed[i])
  );
}

/** The inputs memo saw the last errors name, for s's inputs; [] for another set of inputs or none. */
function seenFailing(s: Status, memo: InputMemo | undefined): readonly number[] {
  return memo?.inputs === s.inputs.join('\n') ? memo.failed : [];
}

/**
 * The inputs of s that failed and that no state of theirs tells. Server
 * v2.0.1 does not retry a failed input while another plays by hand or
 * above it: it reads idle, as one never opened does, with its failure in
 * its errors. So an idle input whose newest error came after it last
 * delivered has failed. The server gives no time of that: the memory does,
 * and an input it never saw deliver counts by its errors alone. A v2.0.0
 * status has no such state: the inputs seen failing.
 */
export function failedOf(s: Status | undefined, memo: InputMemo | undefined): readonly number[] {
  if (s === undefined) return [];
  if (!hasStats(s)) return seenFailing(s, memo);
  const good = memo?.inputs === s.inputs.join('\n') ? memo.good : undefined;
  return s.input_stats
    .filter((i) => i.state === 'idle' && i.errors.length > 0 && i.errors.at(-1)?.at !== good?.[i.index])
    .map((i) => i.index);
}

/** Whether input i is down: it retries or it is idle and failed; without statistics, seen failing and not in use. failed is failedOf's. */
export function isDown(s: Status, i: number, failed: readonly number[]): boolean {
  const state = s.input_stats?.find((x) => x.index === i)?.state;
  if (state === undefined) return i !== s.active_input && failed.includes(i);
  return state === 'backoff' || (state === 'idle' && failed.includes(i));
}

export type HealthLabel = 'exhausted' | 'degraded';
export type Health = { label: HealthLabel | null; reasons: string[] };

export const NO_HEALTH: Health = { label: null, reasons: [] };

/** What Failed of an idle input rests on, said in the title of the word: the server gives no time of its last delivery. */
export const FAILED_LIMITS = 'Failed when it was last tried, as far as this console has seen.';

/** Why Exhausted can be late or missing: the memory's limits, said in the badge's title. */
export const EXHAUSTED_LIMITS =
  'Read from the last errors this console saw since the page loaded, never while an input is in use: ' +
  'a failure overwritten between two reads is missed, so the label can come a read late, or not at all.';

const WAITING: ReadonlySet<Status['state']> = new Set(['no_input', 'backoff', 'starting']);

/**
 * The label the console derives from s and the memo of its inputs.
 * Exhausted: no input is in use (state no_input, backoff, or starting,
 * which a generation whose inputs were dead from the start never leaves),
 * and every input was seen failing since one was last in use. Degraded: it
 * runs on a backup input, or NVENC fell back to the codec's software
 * encoder; the server counts that at every encoder open, so it is a number
 * of times, not of renditions. A stopped or disabled stream is never
 * labelled.
 */
export function healthOf(s: Status, memo: InputMemo | undefined): Health {
  const n = s.inputs.length;
  if (WAITING.has(s.state) && s.active_input === -1 && n > 0) {
    const failed = seenFailing(s, memo);
    for (let i = 0; i < n; i++) if (!failed.includes(i)) return NO_HEALTH;
    return { label: 'exhausted', reasons: ['Every input failed since the stream last had one in use.'] };
  }
  if (s.state !== 'running') return NO_HEALTH;
  const reasons: string[] = [];
  if (s.active_input > 0) reasons.push(`On input ${s.active_input + 1}, a backup: input 1 is not in use.`);
  const fell = s.transcoder?.encoder_fallbacks ?? 0;
  if (fell > 0) reasons.push(`NVENC fell back to the software encoder ${fell === 1 ? 'once' : `${fell} times`}.`);
  return reasons.length === 0 ? NO_HEALTH : { label: 'degraded', reasons };
}

/**
 * The shared memory, for the tab's life and never stored: by server,
 * user and stream, so the list and the stream page show the same labels.
 */
const MEMOS = new Map<string, InputMemo>();

/** Forget every memo (tests). */
export function forgetInputMemos(): void {
  MEMOS.clear();
}

export interface InputMemos {
  /**
   * Notes s, read at time at (its query's dataUpdatedAt), for the stream
   * named s.name and returns its memo. Idempotent, so it may run in render.
   */
  note(s: Status, at?: number): InputMemo;
}

/** The input memory of the signed-in user on the current server; the same object while they stay. */
export function useInputMemos(): InputMemos {
  const session = useSession();
  const prefix = session === null ? '' : `${session.server.url}\n${session.user}\n`;
  return useMemo(
    () => ({
      note(s: Status, at?: number) {
        const key = prefix + s.name;
        const memo = noteStatus(MEMOS.get(key), s, at);
        MEMOS.set(key, memo);
        return memo;
      },
    }),
    [prefix],
  );
}
