import { useCallback, useEffect, useRef, useState } from 'react';
import type { RefusalReason } from '../../api/contract';
import { usePolicy, usePolicyStatus, useSession } from '../../api/queries';
import { grownReasons, REFUSAL_SETTLE_MS, refusalText } from './refusal';

/** What a page says while its stream's playback policy is read for the first time. */
export const READING_POLICY = "Reading the stream's playback policy…";

export interface PlaybackPolicy {
  /** Whether the policy's first read is still running: nothing may play before it. */
  waiting: boolean;
  /** Whether the policy requires a play token. */
  requiresToken: boolean;
  /** What a refused play says: the policy, and why when its counts tell; absent without a policy. */
  refusal?: string;
  /** Tells the hook that the media server refused a play (Player's onRefused). */
  onRefused(): void;
}

/**
 * The playback policy of a stream as its player needs it (contract C):
 * whether it requires a token, and why it refused a play. code is the
 * resolved document's playback_policy; '' reads nothing and never waits.
 *
 * Only the first read is waited for: a failed one starts over as pending
 * on a window focus or an event, which must not take a running player
 * away. A read that failed counts as no token needed; a refusal then names
 * the policy.
 *
 * The status is read once beside the policy, before anything plays. At a
 * refusal its last read is kept, and REFUSAL_SETTLE_MS later it is read
 * again: the reasons whose counts grew are why. Until then, and when
 * nothing grew or the read failed, the text names the policy alone.
 */
export function usePlaybackPolicy(code: string): PlaybackPolicy {
  const role = useSession()?.role;
  const policy = usePolicy(code);
  const status = usePolicyStatus(code);
  const answered = useRef<string | null>(null);
  if (policy.isSuccess || policy.isError) answered.current = code;

  // The reasons of the last refusal, with the policy they are of.
  const [found, setFound] = useState<{ code: string; reasons: RefusalReason[] } | null>(null);
  const latest = useRef({ data: status.data, refetch: status.refetch });
  latest.current = { data: status.data, refetch: status.refetch };
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // Each refusal takes a number: a read applies only while its refusal is the newest.
  const op = useRef(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: another policy, or unmounting, drops what waits.
  useEffect(
    () => () => {
      op.current += 1;
      clearTimeout(timer.current);
    },
    [code],
  );

  const onRefused = useCallback(() => {
    if (code === '') return;
    const my = ++op.current;
    const before = latest.current.data;
    setFound(null);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      void latest.current.refetch().then((r) => {
        if (op.current === my && r.isSuccess) setFound({ code, reasons: grownReasons(before, r.data) });
      });
    }, REFUSAL_SETTLE_MS);
  }, [code]);

  return {
    waiting: code !== '' && policy.isLoading && answered.current !== code,
    requiresToken: policy.data?.data.require_token === true,
    onRefused,
    ...(code === ''
      ? {}
      : { refusal: refusalText(code, found?.code === code ? found.reasons : [], role !== 'editor') }),
  };
}
