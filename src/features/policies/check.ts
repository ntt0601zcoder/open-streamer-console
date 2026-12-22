import type { Policy } from '../../api/contract';
import { MASK } from '../../lib/redact';
import { LIST_KEYS, type ListKey, linesOf, type PolicyDraft, toPolicy } from './draft';

/**
 * The policy editor's checks at Save, with the server's rules (contract C,
 * spec.Policy.Validate). The rules that need the server's config (a GeoIP
 * database, a secret to sign with) are its 422, whose lines about this
 * policy placePolicyErrors puts on the controls.
 */

const MAX_NAME = 128;
const MAX_DESCRIPTION = 1024;
const MAX_LINES = 256;
const MAX_DOMAIN = 253;
const MAX_POLICY = 64 * 1024;

const bytes = (s: string) => new TextEncoder().encode(s).length;

/** ok; else the network to write (canonical), or that the address is IPv4 written as IPv6 (mapped). */
export type CidrCheck = { ok: true } | { ok: false; canonical?: string; mapped?: boolean };

/** The 4 bytes of an IPv4 address with no leading zeros, or null. */
function parseV4(s: string): number[] | null {
  const parts = s.split('.');
  if (parts.length !== 4 || !parts.every((p) => /^(0|[1-9]\d{0,2})$/.test(p) && Number(p) <= 255)) return null;
  return parts.map(Number);
}

/** The 16 bytes of an IPv6 address with no zone, its last 32 bits as IPv4 or not, or null. */
function parseV6(s: string): number[] | null {
  let text = s;
  const colon = s.lastIndexOf(':');
  if (colon < 0) return null;
  if (s.includes('.')) {
    const v4 = parseV4(s.slice(colon + 1));
    if (v4 === null) return null;
    const [a = 0, b = 0, c = 0, d = 0] = v4;
    text = `${s.slice(0, colon + 1)}${(a * 256 + b).toString(16)}:${(c * 256 + d).toString(16)}`;
  }
  const halves = text.split('::');
  if (halves.length > 2) return null;
  const [head = [], tail = []] = halves.map((h) => (h === '' ? [] : h.split(':')));
  const missing = 8 - head.length - tail.length;
  if (halves.length === 2 ? missing < 1 : missing !== 0) return null;
  const groups = [...head, ...Array<string>(missing).fill('0'), ...tail];
  if (!groups.every((g) => /^[0-9A-Fa-f]{1,4}$/.test(g))) return null;
  return groups.flatMap((g) => {
    const n = Number.parseInt(g, 16);
    return [n >> 8, n & 255];
  });
}

/** An address's text: dotted for 4 bytes; for 16, lower-case groups with the first longest run of zeros as ::. */
function formatIp(b: readonly number[]): string {
  if (b.length === 4) return b.join('.');
  const groups: number[] = [];
  for (let i = 0; i < 16; i += 2) groups.push((b[i] ?? 0) * 256 + (b[i + 1] ?? 0));
  let at = -1;
  let len = 1;
  for (let i = 0; i < 8; i++) {
    let n = 0;
    while (i + n < 8 && groups[i + n] === 0) n++;
    if (n > len) {
      at = i;
      len = n;
    }
  }
  const hex = (g: readonly number[]) => g.map((x) => x.toString(16)).join(':');
  return at < 0 ? hex(groups) : `${hex(groups.slice(0, at))}::${hex(groups.slice(at + len))}`;
}

const isMapped = (b: readonly number[]) =>
  b.length === 16 && b.slice(0, 10).every((x) => x === 0) && b[10] === 255 && b[11] === 255;

/** Whether s is an IPv4 or IPv6 address or a CIDR as the server takes it (spec.CheckPrefix), or what to write instead. */
export function checkCidr(s: string): CidrCheck {
  const slash = s.indexOf('/');
  const addr = slash < 0 ? s : s.slice(0, slash);
  const ip = parseV4(addr) ?? parseV6(addr);
  if (ip === null) return { ok: false };
  let length = ip.length * 8;
  if (slash >= 0) {
    const written = s.slice(slash + 1);
    if (!/^(0|[1-9]\d{0,2})$/.test(written) || Number(written) > length) return { ok: false };
    length = Number(written);
  }
  if (isMapped(ip)) return { ok: false, mapped: true };
  const network = ip.map((b, i) => {
    const kept = Math.min(8, Math.max(0, length - i * 8));
    return b & (0xff00 >> kept) & 0xff;
  });
  if (network.every((b, i) => b === ip[i])) return { ok: true };
  return { ok: false, canonical: `${formatIp(network)}/${length}` };
}

/** The UTF-8 length of p's compact JSON, which the server bounds. */
export function policyBytes(p: Policy): number {
  return bytes(JSON.stringify(p));
}

function ipLine(v: string): string | null {
  const c = checkCidr(v);
  if (c.ok) return null;
  if (c.mapped === true) return `write the IPv4 address itself, not ${v}.`;
  if (c.canonical !== undefined) return `${v} has bits past its length: write ${c.canonical}.`;
  return `${v} is not an address or a CIDR such as 10.0.0.0/8.`;
}

const countryLine = (v: string) =>
  /^[A-Za-z]{2}$/.test(v) ? null : `${v} is not a two-letter country code such as VN.`;

const playerLine = (v: string) => (/^[\x20-\x7e]{1,256}$/.test(v) ? null : 'use 1 to 256 printable ASCII characters.');

const domainLine = (v: string) =>
  v.length <= MAX_DOMAIN && v.split('.').every((l) => /^[A-Za-z0-9-]{1,63}$/.test(l))
    ? null
    : `${v} is not a host name such as example.com (no scheme, port, path or *).`;

/** What is wrong with an entry of each list, or null. */
const LINE: Record<ListKey, (v: string) => string | null> = {
  deny_ips: ipLine,
  allow_ips: ipLine,
  deny_countries: countryLine,
  allow_countries: countryLine,
  deny_user_agents: playerLine,
  allow_user_agents: playerLine,
  allowed_domains: domainLine,
};

/** A list's error: too many entries, else its first bad line, numbered as the text shows it, and how many more are bad. */
function checkList(text: string, check: (v: string) => string | null): string | null {
  const lines = linesOf(text);
  if (lines.filter((l) => l !== '').length > MAX_LINES) return `At most ${MAX_LINES} lines.`;
  const bad = lines.flatMap((v, i) => {
    const why = v === '' ? null : check(v);
    return why === null ? [] : [`Line ${i + 1}: ${why}`];
  });
  if (bad.length === 0) return null;
  return bad.length === 1 ? (bad[0] ?? null) : `${bad[0]} (and ${bad.length - 1} more)`;
}

// \p{Cc} is C0, DEL and C1: Go's unicode.IsControl.
const label = (s: string, max: number) =>
  bytes(s) > max || /\p{Cc}/u.test(s) ? `At most ${max} bytes, with no control characters.` : null;

function checkSecret(s: string, isNew: boolean): string | null {
  if (s === '') return null;
  if (s === MASK)
    return isNew
      ? 'xxxxx stands for a stored secret, and a new policy has none: type a secret or leave it empty.'
      : null;
  return /^[\x21-\x7e]{16,256}$/.test(s) ? null : 'Empty, or 16 to 256 printable ASCII characters with no spaces.';
}

/** Every error of d by its control's key (code, name, description, token_secret, lists.<key>), and size for the whole; {} when it may be sent. */
export function checkPolicy(d: PolicyDraft, isNew: boolean): Record<string, string> {
  const out: Record<string, string> = {};
  const set = (key: string, text: string | null) => {
    if (text !== null) out[key] = text;
  };
  if (isNew && !/^[A-Za-z0-9_-]{1,64}$/.test(d.code)) out.code = 'Use 1 to 64 letters, digits, - or _.';
  set('name', label(d.name, MAX_NAME));
  set('description', label(d.description, MAX_DESCRIPTION));
  set('token_secret', checkSecret(d.token_secret, isNew));
  for (const k of LIST_KEYS) set(`lists.${k}`, checkList(d.lists[k], LINE[k]));
  if (policyBytes(toPolicy(d)) > MAX_POLICY) out.size = 'The policy is larger than 64 KiB encoded: shorten its lists.';
  return out;
}

/** The entry a config error names first: policies[1] (geo), streams[0], sessions. */
const ENTRY = /^(?:(?:policies|templates|streams)\[\d+\](?: \(([A-Za-z0-9_-]+)\))?|[a-z_]+(?=\.))/;

/** The key at the start of what follows the entry, or of a line with none. */
const KEY = new RegExp(
  `^(?:spec: validate: |\\.)?(code|name|description|require_token|token_secret|${LIST_KEYS.join('|')})(?=[:[])`,
);

/**
 * A 422's lines about the policy code, on the controls whose keys they
 * name; the rest are unplaced. The server judges the whole config, so a
 * line may name another entry, one it left out at its last load: elsewhere
 * is true then, as no edit here mends it. An entry left out for what it
 * names ("… was left out") follows from another line, which tells.
 */
export function placePolicyErrors(
  details: readonly string[],
  code: string,
): {
  placed: Record<string, string>;
  unplaced: string[];
  elsewhere: boolean;
} {
  const placed: Record<string, string> = {};
  const unplaced: string[] = [];
  let elsewhere = false;
  for (const line of details) {
    const entry = ENTRY.exec(line);
    const own = entry === null || (line.startsWith('policies[') && entry[1] === code);
    const key = own ? KEY.exec(line.slice(entry?.[0].length ?? 0))?.[1] : undefined;
    if (key === undefined) {
      unplaced.push(line);
      if (!own && !line.endsWith(' was left out')) elsewhere = true;
      continue;
    }
    const at = (LIST_KEYS as readonly string[]).includes(key) ? `lists.${key}` : key;
    placed[at] = placed[at] === undefined ? line : `${placed[at]} ${line}`;
  }
  return { placed, unplaced, elsewhere };
}
