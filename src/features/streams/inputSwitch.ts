import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ApiError, api } from '../../api/client';
import type { ActivateResult, InputError, Status } from '../../api/contract';
import { invalidate } from '../../api/queries';
import { onSession } from '../../api/session';
import { redactText } from '../../lib/redact';
import { type ToastTone, useToast } from '../../ui/Toasts';

/**
 * The manual input switch (contract B): POST the activate route, then
 * follow the stream's status until the input takes over, fails, or its
 * deadline passes. Input numbers are 1-based in the words (Input 1 is
 * index 0), as the dots and the Inputs card say them.
 */

/** An input's start limit without timeout_sec. */
export const DEFAULT_START_SEC = 10;
/** The pipeline's stall limit (the server's pipeline.DefaultStallTimeout): 15 s in all by default, as its error says. */
export const STALL_SEC = 5;
/** How long after the deadline a status read may still show the outcome. */
export const SETTLE_GRACE_MS = 5_000;
/** How often the status is read while a switch is pending. */
export const PENDING_POLL_MS = 2_000;

/** Contract B's switch deadline: the input's start limit plus the stall limit. */
export function switchDeadlineMs(timeoutSec: number | undefined): number {
  const start = timeoutSec !== undefined && timeoutSec > 0 ? timeoutSec : DEFAULT_START_SEC;
  return (start + STALL_SEC) * 1000;
}

/** POST /api/v1/streams/{name}/inputs/{index}/activate, no body; resolves to the 200 or 202 body. */
export async function activateInput(name: string, index: number): Promise<ActivateResult> {
  const r = await api<ActivateResult>(`/api/v1/streams/${encodeURIComponent(name)}/inputs/${index}/activate`, {
    method: 'POST',
  });
  return r.data;
}

/** The words of a refused or failed activate request for input index. */
export function switchErrorText(err: unknown, index: number): string {
  if (err instanceof ApiError) {
    if (err.status === 409 && err.code === 'not_running') return 'Not switched: the stream is not running.';
    if (err.status === 404 && err.message === 'no such input')
      return `Not switched: input ${index + 1} no longer exists.`;
    if (err.status === 404 && err.message === 'no such stream') return 'Not switched: the stream no longer exists.';
    if (err.status === 403) return 'Not switched: switching inputs needs the editor role.';
    if (err.status === 503) return 'Not switched: the server is stopping.';
  }
  const message = err instanceof Error ? err.message : String(err);
  return `Not switched: ${redactText(message)}`;
}

/** The key of an input error, to tell the errors an input already had from new ones. */
export const errorKey = (e: InputError): string => `${e.at}\n${e.message}`;

/**
 * at: the time the 202 arrived (Date.now()); only status reads with dataUpdatedAt >= at may settle it.
 * seen: the target input's errors (errorKey) in the last status before the 202. An error not in it is
 * new; the server's at is never compared with the browser's clock.
 * known: whether the input's start limit was known when it was chosen (the deadline is then exact).
 */
export interface PendingSwitch {
  input: number;
  from: number;
  at: number;
  until: number;
  seen: ReadonlySet<string>;
  known: boolean;
}

/** A pending switch's outcome so far. */
export type Settled = 'took' | 'failed' | 'timeout' | 'pending';

/** took: index is active; failed: the pin moved or cleared first; timeout: past until + SETTLE_GRACE_MS. The caller passes only a read taken at or after p.at. */
export function settle(p: PendingSwitch, st: Status, now: number): Settled {
  if (st.active_input === p.input) return 'took';
  if (st.pinned_input !== p.input) return 'failed';
  return now >= p.until + SETTLE_GRACE_MS ? 'timeout' : 'pending';
}

/** The newest error of the target input that was not in p.seen, or null. */
export function newError(p: PendingSwitch, st: Status): InputError | null {
  const errors = st.input_stats?.find((s) => s.index === p.input)?.errors ?? [];
  for (let i = errors.length - 1; i >= 0; i--) {
    const e = errors[i] as InputError;
    if (!p.seen.has(errorKey(e))) return e;
  }
  return null;
}

/**
 * timeoutSec: the input's timeout_sec from the resolved stream (undefined: the server's default),
 * or null when it is not known (the list's menu chosen before its resolved read answered).
 */
export interface InputSwitch {
  pending: PendingSwitch | null;
  /** The request is on its way. */
  busy: boolean;
  activate(index: number, timeoutSec: number | undefined | null): void;
}

// The streams with a switch pending in this tab: a module store, read with useSyncExternalStore.
let switching: ReadonlySet<string> = new Set();
const listeners = new Set<() => void>();

function setSwitching(name: string, on: boolean) {
  if (switching.has(name) === on) return;
  const next = new Set(switching);
  if (on) next.add(name);
  else next.delete(name);
  switching = next;
  for (const l of listeners) l();
}

onSession((s) => {
  if (s !== null || switching.size === 0) return;
  switching = new Set();
  for (const l of listeners) l();
});

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
const snapshot = () => switching;

/** The streams with a switch pending in this tab: the list gives its read time only to their rows. Cleared on sign-out (onSession). */
export function useSwitching(): ReadonlySet<string> {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

/** The words of a 200: the input was already in use (input 0: back to automatic). */
function inUseText(index: number): string {
  return index === 0 ? 'Back to automatic: input 1 is in use.' : `Input ${index + 1} is in use, pinned.`;
}

/** The closing sentence: where the stream is now. */
function where(st: Status | undefined, still: boolean): string {
  const m = st?.active_input ?? -1;
  if (m < 0) return 'The stream has no input in use.';
  return still ? `The stream is still on input ${m + 1}.` : `The stream stayed on input ${m + 1}.`;
}

/** The toast of a pending switch's outcome, with st the last status. */
function outcomeToast(p: PendingSwitch, r: Exclude<Settled, 'pending'>, st: Status | undefined) {
  const n = p.input + 1;
  if (r === 'took')
    return { text: p.input === 0 ? 'Back to automatic: input 1 is in use.' : `Input ${n} took over, pinned.` };
  if (r === 'failed') {
    const e = st === undefined ? null : newError(p, st);
    const why = e === null ? '' : `: ${redactText(e.message)}`;
    return { text: `Input ${n} didn't take over${why}. ${where(st, false)}`, tone: 'error' as ToastTone };
  }
  if (p.known) {
    const s = Math.round((p.until - p.at) / 1000);
    return { text: `Input ${n} didn't take over within ${s} s. ${where(st, false)}`, tone: 'error' as ToastTone };
  }
  return { text: `Input ${n} hasn't taken over yet. ${where(st, true)}`, tone: 'warn' as ToastTone };
}

/** The status and the time it was read (the query's dataUpdatedAt, or the list's read time for a row with a switch pending). */
export function useInputSwitch(name: string, read: { status: Status | undefined; at: number }): InputSwitch {
  const client = useQueryClient();
  const toast = useToast();
  const [pending, setPending] = useState<PendingSwitch | null>(null);
  const [busy, setBusy] = useState(false);
  const last = useRef(read);
  last.current = read;
  const current = useRef<PendingSwitch | null>(null);
  const alive = useRef(true);
  const refresh = useCallback(() => void invalidate(['status'], client), [client]);

  const finish = useCallback(
    (p: PendingSwitch, r: Exclude<Settled, 'pending'>, st: Status | undefined) => {
      if (current.current !== p) return;
      current.current = null;
      setPending(null);
      setSwitching(name, false);
      toast(outcomeToast(p, r, st));
      refresh();
    },
    [name, toast, refresh],
  );

  const activate = useCallback(
    (index: number, timeoutSec: number | undefined | null) => {
      if (busy || current.current !== null) return;
      setBusy(true);
      activateInput(name, index).then(
        (res) => {
          const accepted = `Switching to input ${index + 1}: it takes over at its next key frame.`;
          if (!alive.current) {
            // The page that asked has gone (another stream's, maybe): the answer still shows,
            // naming its stream, and nothing follows it.
            toast({ text: `${name}: ${res.state === 'active' ? inUseText(index) : accepted}` });
            refresh();
            return;
          }
          setBusy(false);
          if (res.state === 'active') {
            toast({ text: inUseText(index) });
            refresh();
            return;
          }
          const st = last.current.status;
          const at = Date.now();
          const p: PendingSwitch = {
            input: index,
            from: st?.active_input ?? -1,
            at,
            until: at + switchDeadlineMs(timeoutSec ?? undefined),
            seen: new Set((st?.input_stats?.find((s) => s.index === index)?.errors ?? []).map(errorKey)),
            known: timeoutSec !== null,
          };
          current.current = p;
          setPending(p);
          setSwitching(name, true);
          toast({ text: accepted });
          refresh();
        },
        (err: unknown) => {
          const why = switchErrorText(err, index);
          if (alive.current) setBusy(false);
          toast({ text: alive.current ? why : `${name}: ${why}`, tone: 'error' });
          refresh();
        },
      );
    },
    [busy, name, toast, refresh],
  );

  // A read taken at or after the 202 may settle it; an older one, cached or in flight, may not.
  useEffect(() => {
    const p = current.current;
    const st = read.status;
    if (p === null || st === undefined || read.at < p.at) return;
    const r = settle(p, st, Date.now());
    if (r !== 'pending') finish(p, r, st);
  }, [read.status, read.at, finish]);

  // While pending: the status every PENDING_POLL_MS while visible, and the deadline even with no read.
  useEffect(() => {
    if (pending === null) return;
    const poll = setInterval(() => {
      if (document.visibilityState === 'visible') refresh();
    }, PENDING_POLL_MS);
    const deadline = setTimeout(
      () => finish(pending, 'timeout', last.current.status),
      pending.until + SETTLE_GRACE_MS - Date.now(),
    );
    return () => {
      clearInterval(poll);
      clearTimeout(deadline);
    };
  }, [pending, refresh, finish]);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      if (current.current !== null) {
        current.current = null;
        setSwitching(name, false);
      }
    };
  }, [name]);

  return { pending, busy, activate };
}
