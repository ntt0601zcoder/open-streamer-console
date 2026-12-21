import { type PolicyStatus, REFUSAL_REASONS, type RefusalReason } from '../../api/contract';
import { reasonWords } from '../policies/rules';
import { REFUSED } from './engines';

/**
 * Why the media server refused a play (contract C). Its 403 says nothing,
 * by design; the stream's playback policy counts its refusals by reason,
 * so the counts that grew around the 403 say why. Another viewer refused
 * by the same policy at the same moment may add a reason of their own.
 */

/** How long after a refusal the policy's status is read again: its counts have moved by then. */
export const REFUSAL_SETTLE_MS = 1_500;

/** The reasons whose counts grew between two reads of a policy's status, largest growth first. */
export function grownReasons(before: PolicyStatus | undefined, after: PolicyStatus): RefusalReason[] {
  const growth = (r: RefusalReason) => (after.refused[r] ?? 0) - (before?.refused[r] ?? 0);
  return REFUSAL_REASONS.filter((r) => growth(r) > 0).sort((a, b) => growth(b) - growth(a));
}

/**
 * The stage's text for a refused play: the policy that refused it and the
 * reasons, when some grew; without a policy, what the player says itself.
 */
export function refusalText(
  code: string | undefined,
  reasons: readonly RefusalReason[],
  viewerNeedsToken: boolean,
): string {
  if (code === undefined || code === '') return REFUSED;
  const by = `The media server refused this stream: its playback policy ${code}`;
  if (reasons.length === 0) return `${by} does not allow this browser.`;
  const why = `${by} refused it (${reasons.map(reasonWords).join(', ')}).`;
  return viewerNeedsToken && reasons.includes('missing')
    ? `${why} A token from an editor or a token user would let it play.`
    : why;
}
