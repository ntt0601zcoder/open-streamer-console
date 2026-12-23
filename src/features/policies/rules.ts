import type { Policy, RefusalReason } from '../../api/contract';
import { redactText } from '../../lib/redact';

/**
 * A playback policy in words (contract C): its token rule, its lists in a
 * line, and the reasons a play is refused for. Pure text, shared by the
 * Policies pages, the stream editor and playback.
 */

/** The player limits of the config (sessions.max_players…) that refuse a play, as session.refused names them. */
type LimitReason = 'address_limit' | 'stream_limit' | 'server_limit';

/** Each reason a play is refused for, in a few words: a policy's own, a kicked viewer's hold, a policy that is gone and a player limit. */
export const REASON_TEXT: Record<RefusalReason | 'held' | 'unknown_policy' | LimitReason, string> = {
  ip_denied: 'Address denied',
  ip_not_allowed: 'Address not allowed',
  country_denied: 'Country denied',
  country_not_allowed: 'Country not allowed',
  user_agent_denied: 'Player denied',
  user_agent_not_allowed: 'Player not allowed',
  domain_not_allowed: 'Page domain not allowed',
  geoip_unavailable: 'No GeoIP database',
  missing: 'No token',
  invalid: 'Bad token',
  expired: 'Token expired',
  held: 'Kicked a moment ago',
  unknown_policy: 'Unknown policy',
  address_limit: 'Too many players from its address',
  stream_limit: 'Too many players on the stream',
  server_limit: 'Too many players on the server',
};

/** A reason inside a sentence: its REASON_TEXT from a small letter, or one this console does not know as the server names it. */
export function reasonWords(reason: string): string {
  if (!Object.hasOwn(REASON_TEXT, reason)) return redactText(reason);
  const t = REASON_TEXT[reason as keyof typeof REASON_TEXT];
  return t.charAt(0).toLowerCase() + t.slice(1);
}

/** The seven lists of a policy, in the order the pages show them, with their names. */
export const LIST_LABEL: Record<
  | 'deny_ips'
  | 'allow_ips'
  | 'deny_countries'
  | 'allow_countries'
  | 'deny_user_agents'
  | 'allow_user_agents'
  | 'allowed_domains',
  string
> = {
  deny_ips: 'Denied addresses',
  allow_ips: 'Allowed addresses',
  deny_countries: 'Denied countries',
  allow_countries: 'Allowed countries',
  deny_user_agents: 'Denied players',
  allow_user_agents: 'Allowed players',
  allowed_domains: 'Allowed page domains',
};

type ListKey = keyof typeof LIST_LABEL;

/** A policy's keys, in the contract's order. */
export const POLICY_KEYS = [
  'code',
  'name',
  'description',
  'require_token',
  'token_secret',
  'allow_ips',
  'deny_ips',
  'allow_countries',
  'deny_countries',
  'allow_user_agents',
  'deny_user_agents',
  'allowed_domains',
] as const satisfies readonly (keyof Policy)[];

/** p's keys that this console does not know, with their values, as a server newer than it sent them; {} without one. */
export function unknownIn(p: Policy): Record<string, unknown> {
  const known: readonly string[] = POLICY_KEYS;
  return Object.fromEntries(Object.entries(p).filter(([k]) => !known.includes(k)));
}

/** What a server without the policy routes is told (the older-server rule). */
export const NO_POLICIES = 'This server has no playback policies: they arrive with Open Streamer v2.0.1.';

/** The policy's token rule: whether a token is required, and whose secret signs it. */
export function tokenText(p: Policy): string {
  const own = (p.token_secret ?? '') !== '';
  if (p.require_token === true) return own ? 'Required, own secret' : 'Required, server secret';
  return own ? 'Not required, own secret kept' : 'Not required';
}

/** How many countries a summary names before it counts the rest. */
const NAMED_COUNTRIES = 3;

const counted = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

function countries(list: readonly string[]): string {
  const named = list
    .slice(0, NAMED_COUNTRIES)
    .map((c) => c.toUpperCase())
    .join(', ');
  const rest = list.length - NAMED_COUNTRIES;
  return rest > 0 ? `${named} and ${rest} more` : named;
}

/** A non-empty list as its part of the summary. */
const PART: Record<ListKey, (list: readonly string[]) => string> = {
  deny_ips: (l) => `Deny ${counted(l.length, 'address rule')}`,
  allow_ips: (l) => `Allow ${counted(l.length, 'address rule')}`,
  deny_countries: (l) => `Deny ${countries(l)}`,
  allow_countries: (l) => `Allow ${countries(l)}`,
  deny_user_agents: (l) => `Deny ${counted(l.length, 'player')}`,
  allow_user_agents: (l) => `Allow ${counted(l.length, 'player')}`,
  allowed_domains: (l) => counted(l.length, 'page domain'),
};

/** The policy's lists that hold something, in LIST_LABEL's order. */
export function listsOf(p: Policy): { key: ListKey; label: string; entries: readonly string[] }[] {
  return (Object.keys(LIST_LABEL) as ListKey[])
    .map((key) => ({ key, label: LIST_LABEL[key], entries: p[key] ?? [] }))
    .filter((l) => l.entries.length > 0);
}

/**
 * The policy's rules in a line: each non-empty list counted, or its
 * countries named, and how many settings this console does not know, as each
 * may be a rule; "No rules" without any.
 */
export function rulesSummary(p: Policy): string {
  const unknown = Object.keys(unknownIn(p)).length;
  const parts = listsOf(p).map((l) => PART[l.key](l.entries));
  if (unknown > 0) parts.push(counted(unknown, 'unknown setting'));
  return parts.length === 0 ? 'No rules' : parts.join(' · ');
}
