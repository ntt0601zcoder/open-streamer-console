import { yamlLanguage } from '@codemirror/lang-yaml';
import type { Role } from '../../api/session';

/**
 * The config text read through its YAML syntax tree (R-CN14:
 * @codemirror/lang-yaml's parser, no @lezer import): the outline of the
 * editor, the users panel's rows, and the two text edits the users panel
 * makes. Each edit changes only the text it must, so comments, quoting and
 * indentation elsewhere stay as written.
 */

export interface OutlineItem {
  label: string;
  kind: 'section' | 'template' | 'user' | 'stream';
  /** The offset in the text the item starts at: where the outline moves the cursor. */
  from: number;
  /** A user's role and streams (null: the key is absent, so every stream). */
  meta?: { role?: string; streams?: string[] | null };
}

type Tree = ReturnType<typeof yamlLanguage.parser.parse>;
type Node = Tree['topNode'];

const parse = (yaml: string): Tree => yamlLanguage.parser.parse(yaml);

function children(n: Node): Node[] {
  const out: Node[] = [];
  for (let c = n.firstChild; c !== null; c = c.nextSibling) out.push(c);
  return out;
}

const isMapping = (n: Node) => n.name === 'BlockMapping' || n.name === 'FlowMapping';
const isSequence = (n: Node) => n.name === 'BlockSequence' || n.name === 'FlowSequence';

/** The text of a scalar node: a quoted one unquoted, a plain one trimmed. */
function scalar(yaml: string, n: Node): string {
  const raw = yaml.slice(n.from, n.to).trim();
  if (n.name === 'QuotedLiteral') {
    if (raw.startsWith("'")) return raw.slice(1, -1).replace(/''/g, "'");
    try {
      return JSON.parse(raw) as string;
    } catch {
      return raw.slice(1, -1);
    }
  }
  return raw;
}

/** The first node of a document that is a mapping: the top level. */
function topMapping(tree: Tree): Node | null {
  for (const d of children(tree.topNode)) {
    if (d.name !== 'Document') continue;
    for (const c of children(d)) if (isMapping(c)) return c;
  }
  return null;
}

function keyOf(yaml: string, pair: Node): string | null {
  const k = pair.getChild('Key');
  if (k === null) return null;
  const inner = k.firstChild;
  return inner === null ? yaml.slice(k.from, k.to).trim() : scalar(yaml, inner);
}

/** A pair's value node, or null when it has none (`users:` with nothing after it). */
function valueNode(pair: Node): Node | null {
  let seenColon = false;
  for (const c of children(pair)) {
    if (c.name === ':') seenColon = true;
    else if (seenColon && c.name !== 'Comment') return c;
  }
  return null;
}

function pairs(mapping: Node): Node[] {
  return children(mapping).filter((c) => c.name === 'Pair');
}

function pairNamed(yaml: string, mapping: Node, key: string): Node | null {
  return pairs(mapping).find((p) => keyOf(yaml, p) === key) ?? null;
}

/** The Item nodes of a sequence. */
function itemNodes(seq: Node): Node[] {
  return children(seq).filter((c) => c.name === 'Item');
}

/** The content node of each item of a sequence (null for an empty item). */
function items(seq: Node): (Node | null)[] {
  return itemNodes(seq).map((it) => children(it).find((c) => c.name !== 'Comment') ?? null);
}

/** n.from moved past leading blanks, which the tree puts inside an item's mapping. */
function start(yaml: string, n: Node): number {
  let at = n.from;
  while (at < n.to && (yaml[at] === ' ' || yaml[at] === '\t')) at++;
  return at;
}

function scalarList(yaml: string, n: Node | null): string[] | null {
  if (n === null || !isSequence(n)) return null;
  return items(n).flatMap((c) => (c === null ? [] : [scalar(yaml, c)]));
}

const ENTRY_KINDS: Record<string, OutlineItem['kind']> = { templates: 'template', users: 'user', streams: 'stream' };

/**
 * The outline of a config, in document order: each top-level section, and
 * under templates, users and streams each entry by its name (an entry with
 * no name is labelled by its index, as the server's errors name it). A user
 * carries its role and its streams.
 */
export function outline(yaml: string): OutlineItem[] {
  const top = topMapping(parse(yaml));
  if (top === null) return [];
  const out: OutlineItem[] = [];
  for (const p of pairs(top)) {
    const key = keyOf(yaml, p);
    if (key === null) continue;
    out.push({ label: key, kind: 'section', from: p.from });
    const kind = ENTRY_KINDS[key];
    const v = valueNode(p);
    if (kind === undefined || v === null || !isSequence(v)) continue;
    itemNodes(v).forEach((it, i) => {
      const m = children(it).find((c) => c.name !== 'Comment') ?? null;
      // Every entry is listed, an empty one too, so the nth of a kind is the server's [n].
      const name = m !== null && isMapping(m) ? pairNamed(yaml, m, 'name') : null;
      const nv = name === null ? null : valueNode(name);
      const label = nv === null ? `${key}[${i}]` : scalar(yaml, nv);
      // An empty entry starts at its dash: the tree puts its empty Item after the line.
      const dash = it.prevSibling?.name === '-' ? it.prevSibling : null;
      const from = m !== null ? start(yaml, m) : (dash?.from ?? it.from);
      const item: OutlineItem = { label, kind, from };
      if (kind === 'user' && m !== null && isMapping(m)) {
        const role = pairNamed(yaml, m, 'role');
        const rv = role === null ? null : valueNode(role);
        const streams = pairNamed(yaml, m, 'streams');
        item.meta = {
          ...(rv === null ? {} : { role: scalar(yaml, rv) }),
          streams: streams === null ? null : (scalarList(yaml, valueNode(streams)) ?? []),
        };
      }
      out.push(item);
    });
  }
  return out;
}

/** A place a server error names: a line, or an entry (`streams[3]`), with its offset in a text. */
export interface ErrorPlace {
  /** How the error names it: `line 41` or `streams[3]`. */
  name: string;
  at: number;
}

/** The start of the line an error names (`line 49`, counted from 1), in yaml; null when none or past the end. */
export function lineTarget(yaml: string, message: string): ErrorPlace | null {
  const line = /\bline (\d+)\b/.exec(message);
  if (line === null) return null;
  const n = Number(line[1]);
  let at = 0;
  for (let i = 1; i < n; i++) {
    const nl = yaml.indexOf('\n', at);
    if (nl < 0) return null;
    at = nl + 1;
  }
  return { name: line[0], at };
}

/** The entry an error starts with (`streams[3]`, `templates[0]`, `users[2]`), in yaml; null when none or absent. */
export function refTarget(yaml: string, message: string): ErrorPlace | null {
  const ref = /^(templates|users|streams)\[(\d+)\]/.exec(message);
  if (ref === null) return null;
  const kind = ENTRY_KINDS[ref[1] ?? ''];
  // outline lists every entry, named, nameless or empty, so the nth of a kind is entry n.
  const at = outline(yaml).filter((o) => o.kind === kind)[Number(ref[2])]?.from;
  return at === undefined ? null : { name: ref[0], at };
}

/**
 * Where a server error points in yaml: its line when the error names one,
 * else its entry, else null. Lines count in the text that was sent.
 */
export function errorTarget(yaml: string, message: string): number | null {
  return (lineTarget(yaml, message) ?? refTarget(yaml, message))?.at ?? null;
}

/** The column of offset at in its line. */
function column(yaml: string, at: number): number {
  return at - (yaml.lastIndexOf('\n', at - 1) + 1);
}

/** The offset of the end of the line that holds at (before its newline). */
function lineEnd(yaml: string, at: number): number {
  const nl = yaml.indexOf('\n', at);
  return nl < 0 ? yaml.length : nl;
}

const KEYWORDS = new Set(['true', 'false', 'null', 'yes', 'no', 'on', 'off', 'y', 'n', '~']);

/** A user or stream name as YAML: plain when it reads back as the same string, else quoted. */
function yamlName(s: string): string {
  return /^[a-z][a-z0-9._-]*$/.test(s) && !KEYWORDS.has(s) ? s : JSON.stringify(s);
}

// What a hash may hold: the server's form, pbkdf2-sha256$<n>$<b64>$<b64>. Nothing that could end the quotes.
const HASH = /^[A-Za-z0-9+/=$-]+$/;

function checkHash(hash: string) {
  if (!HASH.test(hash)) throw new Error('config: the hash holds characters a hash never has');
}

export interface NewUser {
  name: string;
  role: Role;
  streams?: string[];
  hash: string;
}

/** u as a block entry: the dash at column dashCol, its keys at keyCol (as the list has them). */
function userLines(u: NewUser, dashCol: number, keyCol: number): string {
  const gap = Math.max(1, keyCol - dashCol - 1);
  const key = ' '.repeat(dashCol + 1 + gap);
  const lines = [`${' '.repeat(dashCol)}-${' '.repeat(gap)}name: ${yamlName(u.name)}`, `${key}role: ${u.role}`];
  if (u.streams !== undefined && u.streams.length > 0)
    lines.push(`${key}streams: [${u.streams.map(yamlName).join(', ')}]`);
  lines.push(`${key}password: "${u.hash}"`);
  return lines.join('\n');
}

function userFlow(u: NewUser): string {
  const parts = [`name: ${yamlName(u.name)}`, `role: ${u.role}`];
  if (u.streams !== undefined && u.streams.length > 0) parts.push(`streams: [${u.streams.map(yamlName).join(', ')}]`);
  parts.push(`password: "${u.hash}"`);
  return `{${parts.join(', ')}}`;
}

/**
 * yaml with the user u added at the end of users, in the indentation the
 * list already has. Nothing else changes: comments, blank lines and the
 * other entries stay byte for byte. Without a users key, one is added at
 * the end.
 */
export function insertUser(yaml: string, u: NewUser): string {
  checkHash(u.hash);
  const top = topMapping(parse(yaml));
  const users = top === null ? null : pairNamed(yaml, top, 'users');
  if (users === null) {
    const sep = yaml === '' || yaml.endsWith('\n') ? '' : '\n';
    return `${yaml}${sep}users:\n${userLines(u, 2, 4)}\n`;
  }
  const v = valueNode(users);
  const base = column(yaml, users.from);
  if (v === null) {
    const at = lineEnd(yaml, users.from);
    return `${yaml.slice(0, at)}\n${userLines(u, base + 2, base + 4)}${yaml.slice(at)}`;
  }
  if (v.name === 'BlockSequence') {
    const dash = v.getChild('-');
    const list = items(v);
    const first = list[0] ?? null;
    const dashCol = dash === null ? column(yaml, v.from) : column(yaml, dash.from);
    const firstPair = first !== null && first.name === 'BlockMapping' ? pairs(first)[0] : undefined;
    const keyCol = firstPair === undefined ? dashCol + 2 : column(yaml, firstPair.from);
    const itemNodes = children(v).filter((c) => c.name === 'Item');
    const last = itemNodes[itemNodes.length - 1];
    const at = lineEnd(yaml, last === undefined ? v.from : Math.max(last.from, last.to - 1));
    return `${yaml.slice(0, at)}\n${userLines(u, dashCol, keyCol)}${yaml.slice(at)}`;
  }
  if (v.name === 'FlowSequence') {
    const close = v.getChild(']');
    if (items(v).length === 0 || close === null) {
      // users: [] becomes a block list under the key.
      return `${yaml.slice(0, v.from).trimEnd()}\n${userLines(u, base + 2, base + 4)}${yaml.slice(v.to)}`;
    }
    const before = yaml.slice(0, close.from).trimEnd();
    return `${before}, ${userFlow(u)}${yaml.slice(close.from)}`;
  }
  throw new Error('config: users is not a list');
}

/** The mapping of the user named name, or null. */
function userEntry(yaml: string, top: Node | null, name: string): Node | null {
  const users = top === null ? null : pairNamed(yaml, top, 'users');
  const v = users === null ? null : valueNode(users);
  if (v === null || !isSequence(v)) return null;
  for (const m of items(v)) {
    if (m === null || !isMapping(m)) continue;
    const n = pairNamed(yaml, m, 'name');
    const nv = n === null ? null : valueNode(n);
    if (nv !== null && scalar(yaml, nv) === name) return m;
  }
  return null;
}

/**
 * yaml with the password hash of user replaced by hash. Only that value's
 * text changes; the rest of the line (a comment) and every other line stay
 * as written. A user with no password key gets one after its last key.
 */
export function replaceHash(yaml: string, user: string, hash: string): string {
  checkHash(hash);
  const m = userEntry(yaml, topMapping(parse(yaml)), user);
  if (m === null) throw new Error(`config: no user named ${user}`);
  const quoted = `"${hash}"`;
  const pw = pairNamed(yaml, m, 'password');
  if (pw !== null) {
    const v = valueNode(pw);
    if (v !== null) return yaml.slice(0, v.from) + quoted + yaml.slice(v.to);
    const colon = pw.getChild(':');
    const at = colon === null ? pw.to : colon.to;
    return `${yaml.slice(0, at)} ${quoted}${yaml.slice(at)}`;
  }
  const ps = pairs(m);
  const last = ps[ps.length - 1];
  if (m.name === 'FlowMapping' || last === undefined) {
    const close = m.getChild('}');
    if (close === null) throw new Error(`config: the entry of user ${user} cannot take a password`);
    return `${yaml.slice(0, close.from).trimEnd()}, password: ${quoted}${yaml.slice(close.from)}`;
  }
  const at = lineEnd(yaml, Math.max(last.from, last.to - 1));
  return `${yaml.slice(0, at)}\n${' '.repeat(column(yaml, last.from))}password: ${quoted}${yaml.slice(at)}`;
}

/** Each outline item of yaml with its text: from its start to the next item's. */
function regions(yaml: string): Map<string, string> {
  const items = outline(yaml);
  const out = new Map<string, string>();
  items.forEach((o, i) => {
    const key = o.kind === 'section' ? o.label : `${o.kind} ${o.label}`;
    const end = items[i + 1]?.from ?? yaml.length;
    // A repeated name keeps its first region; the server refuses the repeat anyway.
    if (!out.has(key)) out.set(key, yaml.slice(o.from, end).trimEnd());
  });
  return out;
}

/**
 * The parts of the config that differ between before and after, named as
 * the outline names them ("server", "user noc", "stream cam4"), in after's
 * order and then those only before has. A confirm names them as the edits
 * it would lose.
 */
export function changedParts(before: string, after: string): string[] {
  if (before === after) return [];
  const a = regions(before);
  const b = regions(after);
  const out: string[] = [];
  for (const [k, v] of b) if (a.get(k) !== v) out.push(k);
  for (const k of a.keys()) if (!b.has(k)) out.push(k);
  // An edit outside every item (a comment at the top) still counts.
  return out.length === 0 ? ['text outside every section'] : out;
}
