import type { Policy } from '../../api/contract';
import { MASK, redactText } from '../../lib/redact';

/**
 * The policy editor's draft: what its controls hold, free to be anything
 * until Save checks it (check.ts). Each list is one text, an entry a line.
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

/** The draft of p; its token secret is as the server sent it, the mask or nothing. */
export function fromPolicy(p: Policy): PolicyDraft {
  const lists = { ...EMPTY_DRAFT.lists };
  for (const k of LIST_KEYS) lists[k] = (p[k] ?? []).join('\n');
  return {
    code: p.code,
    name: p.name ?? '',
    description: p.description ?? '',
    require_token: p.require_token === true,
    token_secret: p.token_secret ?? '',
    lists,
  };
}

/** A list's lines, trimmed of ASCII white space, blank ones included so that a line keeps its number. */
export const linesOf = (text: string): string[] =>
  text.split('\n').map((l) => l.replace(/^[\t\v\f\r ]+|[\t\v\f\r ]+$/g, ''));

/** The document a save of d sends: blank lines dropped, and what is empty or off left out. */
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
  return p;
}

/** A policy's fields in the contract's order. */
const KEYS: readonly (keyof Policy)[] = [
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
];

/**
 * p as the review's diff shows it: indented JSON in the contract's order,
 * without what is empty or off. A token secret that is set shows as the
 * mask, typed or stored, and every other text is redacted.
 */
export function prettyPolicy(p: Policy): string {
  const out: Record<string, unknown> = {};
  for (const k of KEYS) {
    const v = p[k];
    if (v === undefined || v === '' || v === false || (Array.isArray(v) && v.length === 0)) continue;
    if (k === 'token_secret') out[k] = MASK;
    else if (Array.isArray(v)) out[k] = v.map(redactText);
    else out[k] = typeof v === 'string' ? redactText(v) : v;
  }
  return JSON.stringify(out, null, 2);
}
