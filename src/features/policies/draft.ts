import type { Policy } from '../../api/contract';
import { MASK, redactText, secretName } from '../../lib/redact';
import { POLICY_KEYS, unknownIn } from './rules';

/**
 * The policy editor's draft: what its controls hold, free to be anything
 * until Save checks it (check.ts). Each list is one text, an entry a line.
 * A key that the form does not know, which a server newer than this console
 * added, is held as it came, and toPolicy writes it back.
 */

/** The seven lists, in the order the pages show them. */
export const LIST_KEYS = [
  'deny_ips',
  'allow_ips',
  'deny_countries',
  'allow_countries',
  'deny_user_agents',
  'allow_user_agents',
  'allowed_domains',
] as const;
export type ListKey = (typeof LIST_KEYS)[number];

export interface PolicyDraft {
  code: string;
  name: string;
  description: string;
  require_token: boolean;
  token_secret: string;
  /** Each list, one entry per line. */
  lists: Record<ListKey, string>;
  /** The keys that the form does not know, as stored; absent when there are none. */
  unknown?: Record<string, unknown>;
}

/** A new policy's first draft. */
export const EMPTY_DRAFT: PolicyDraft = {
  code: '',
  name: '',
  description: '',
  require_token: false,
  token_secret: '',
  lists: {
    deny_ips: '',
    allow_ips: '',
    deny_countries: '',
    allow_countries: '',
    deny_user_agents: '',
    allow_user_agents: '',
    allowed_domains: '',
  },
};

/** d with the keys that the form does not know as p has them. */
export function withUnknownOf(d: PolicyDraft, p: Policy): PolicyDraft {
  const { unknown: _, ...rest } = d;
  const unknown = unknownIn(p);
  return Object.keys(unknown).length === 0 ? rest : { ...rest, unknown };
}

/** The draft of p; its token secret is as the server sent it, the mask or nothing. */
export function fromPolicy(p: Policy): PolicyDraft {
  const lists = { ...EMPTY_DRAFT.lists };
  for (const k of LIST_KEYS) lists[k] = (p[k] ?? []).join('\n');
  const d: PolicyDraft = {
    code: p.code,
    name: p.name ?? '',
    description: p.description ?? '',
    require_token: p.require_token === true,
    token_secret: p.token_secret ?? '',
    lists,
  };
  return withUnknownOf(d, p);
}

/** A list's lines, trimmed of ASCII white space, blank ones included so that a line keeps its number. */
export const linesOf = (text: string): string[] =>
  text.split('\n').map((l) => l.replace(/^[\t\v\f\r ]+|[\t\v\f\r ]+$/g, ''));

/** The document a save of d sends: blank lines dropped, what is empty or off left out, and the unknown keys as they came. */
export function toPolicy(d: PolicyDraft): Policy {
  const p: Policy = { code: d.code };
  if (d.name !== '') p.name = d.name;
  if (d.description !== '') p.description = d.description;
  if (d.require_token) p.require_token = true;
  if (d.token_secret !== '') p.token_secret = d.token_secret;
  for (const k of LIST_KEYS) {
    const entries = linesOf(d.lists[k]).filter((l) => l !== '');
    if (entries.length > 0) p[k] = entries;
  }
  return { ...p, ...d.unknown };
}

/**
 * The value of key, one that this console does not know, with its texts
 * redacted and what its name says is a secret hidden: a text, a number, or a
 * whole object, whose own keys may say nothing of it.
 */
function shown(key: string, v: unknown): unknown {
  if (Array.isArray(v)) return v.map((x) => shown(key, x));
  if (v !== null && typeof v === 'object') {
    if (secretName(key) && Object.keys(v).length > 0) return MASK;
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, shown(k, x)]));
  }
  if (typeof v !== 'string' && typeof v !== 'number') return v;
  if (v !== '' && secretName(key)) return MASK;
  return typeof v === 'string' ? redactText(v) : v;
}

/**
 * p as the review's diff shows it: indented JSON in the contract's order,
 * without what is empty or off, then the keys that this console does not
 * know. A token secret that is set shows as the mask, typed or stored, and
 * every other text is redacted.
 */
export function prettyPolicy(p: Policy): string {
  const out: Record<string, unknown> = {};
  for (const k of POLICY_KEYS) {
    const v = p[k];
    if (v === undefined || v === '' || v === false || (Array.isArray(v) && v.length === 0)) continue;
    if (k === 'token_secret') out[k] = MASK;
    else if (Array.isArray(v)) out[k] = v.map(redactText);
    else out[k] = typeof v === 'string' ? redactText(v) : v;
  }
  for (const [k, v] of Object.entries(unknownIn(p))) out[k] = shown(k, v);
  return JSON.stringify(out, null, 2);
}
