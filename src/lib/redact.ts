/** What a hidden value becomes, as on the server (redact.Mask). */
export const MASK = 'xxxxx';

/**
 * The server's redact.secretParts and redact.secretNames, in its order
 * (internal/redact/redact.go). redact.test.ts lists them again, so a drift
 * from the server fails there.
 */
export const SECRET_PARTS: readonly string[] = [
  'pass',
  'pwd',
  'psw',
  'secret',
  'token',
  'signature',
  'credential',
  'hmac',
  'jwt',
  'authorization',
  'sessionid',
  'accesskeyid',
];
export const SECRET_NAMES: readonly string[] = [
  'key',
  'pw',
  'sig',
  'auth',
  'authbasic',
  'loginpas',
  'hash',
  'md5',
  'hdnts',
  'hdnea',
  'wmsauthsign',
  'cred',
  'sid',
];

/**
 * Whether a pair's name names a credential, as the server judges it, in
 * any case: it holds one of SECRET_PARTS, is one of SECRET_NAMES or ends in
 * key, or ends in one of SECRET_NAMES after a character that is no letter
 * or digit (x-sig). In an SRT stream ID after #!::, s is a secret name too.
 */
export function secretName(name: string, afterStreamIdMark = false): boolean {
  const n = name.toLowerCase();
  if (SECRET_PARTS.some((p) => n.includes(p)) || n.endsWith('key')) return true;
  const names = afterStreamIdMark ? [...SECRET_NAMES, 's'] : SECRET_NAMES;
  return names.some(
    (w) => n === w || (n.endsWith(w) && n.length > w.length && !/[a-z0-9]/.test(n.charAt(n.length - w.length - 1))),
  );
}

// userinfo: scheme://…@, to the last @ before the first / ? or #, so a
// password that holds an @ (rtmp://user:p@ss@host/) is masked whole.
const USERINFO = /^([A-Za-z][A-Za-z0-9+.-]*:\/\/)[^/?#]*@/;
// name=value, where the name starts the text or follows a separator, raw
// or percent-escaped, and the value runs to the next raw separator. That
// covers a query, a path, a fragment and an SRT stream ID raw or escaped
// (?streamid=#!::r=a/b?token=t,m=publish).
const PAIR = /(^|[?&,;:#/]|%3[Ff]|%26|%2[Cc]|%3[Bb]|%3[Aa]|%23|%2[Ff])([A-Za-z0-9_.-]+)(=|%3[Dd])([^&,;#?\s]*)/g;
// An escaped separator ends a value only inside a stream ID, where the
// pairs themselves are escaped (%26 and the rest). Elsewhere it is part of
// the value: ?password=a%26b is masked whole.
const ESCAPED_SEP = /%26|%2[Cc]|%3[Bb]|%23|%3[Ff]/;
// A bare name=value in text that is no URL ("token=abc"): the name follows
// the start of the text or a character that cannot be in a name.
const BARE_PAIR = /(^|[^A-Za-z0-9_.%-])([A-Za-z0-9_.-]+)=([^\s&,;"'<>]*)/g;
// The start of an SRT access-control stream ID, #!::, raw or escaped.
const STREAMID_MARK = /(#|%23)(?:!|%21)(?::|%3[Aa]){2}/g;
// MediaMTX's stream ID, read:<path>:<user>:<pass> or publish:…, raw or
// escaped: everything after the third colon is the password.
const C = '(?::|%3[Aa])';
const NOT_C = '(?:(?!:|%3[Aa])[^&#])*';
const MEDIAMTX = new RegExp(`([?&]streamid=(?:read|publish)${C}${NOT_C}${C}${NOT_C}${C})[^&#\\s]*`, 'gi');

/** Where s holds a stream ID after #!::: to the end for a raw '#', else to the end of its query piece. */
function streamIdRegions(s: string): [number, number][] {
  const out: [number, number][] = [];
  for (const m of s.matchAll(STREAMID_MARK)) {
    const at = m.index ?? 0;
    if (m[1] === '#') {
      out.push([at, s.length]);
    } else {
      const rest = s.slice(at).search(/[&#]/);
      out.push([at, rest < 0 ? s.length : at + rest]);
    }
  }
  return out;
}

/**
 * u with every secret value masked (R-CN9). It is a second layer: the
 * server redacts first, and its redact.URL is stricter. This takes the
 * same secret names (secretName) and masks:
 * - the userinfo, whole, to its last @;
 * - the value of each pair whose name is a credential (secretName: token=,
 *   passphrase=, wmsAuthSign=, …), in the query, the path, the fragment and
 *   an SRT stream ID, raw or escaped; after #!:: also s=;
 * - in a MediaMTX stream ID (streamid=read:<path>:<user>:<pass>, or
 *   publish:), everything after the third colon.
 *
 * Unlike the server, it does not cut a publish stream key to its first two
 * characters: the console builds play URLs only. It is idempotent, and
 * text that is no URL comes back masked the same way.
 */
export function redactUrl(u: string): string {
  const s = u.replace(USERINFO, `$1${MASK}@`).replace(MEDIAMTX, `$1${MASK}`);
  const regions = streamIdRegions(s);
  const re = new RegExp(PAIR.source, 'g');
  let out = '';
  let at = 0;
  for (let m = re.exec(s); m !== null; m = re.exec(s)) {
    const [whole, sep = '', name = '', eq = ''] = m;
    const valueAt = m.index + sep.length + name.length + eq.length;
    const nameAt = m.index + sep.length;
    const marked = regions.some(([a, b]) => nameAt > a && nameAt < b);
    if (secretName(name, marked)) {
      let value = whole.slice(valueAt - m.index);
      const cut = marked ? value.search(ESCAPED_SEP) : -1;
      if (cut >= 0) value = value.slice(0, cut);
      out += s.slice(at, valueAt) + MASK;
      at = valueAt + value.length;
      re.lastIndex = at;
    } else {
      // A plain value is read again: a pair may hide inside it (r=live/token=t).
      re.lastIndex = valueAt;
    }
  }
  return out + s.slice(at);
}

const URL_IN_TEXT = /[a-z][a-z0-9+.-]*:\/\/[^\s"'<>]+/gi;

/** A bare name=value outside any URL, its value masked when the name is a secret's. */
function redactBare(text: string): string {
  return text.replace(BARE_PAIR, (whole, pre: string, name: string) =>
    secretName(name) ? `${pre}${name}=${MASK}` : whole,
  );
}

/**
 * Every URL in free text passed through redactUrl, and every bare
 * name=value outside them whose name is a secret's masked too ("token=abc"
 * becomes "token=xxxxx") (R-CN9: every message shown is redacted).
 */
export function redactText(s: string): string {
  let out = '';
  let at = 0;
  for (const m of s.matchAll(URL_IN_TEXT)) {
    const i = m.index ?? 0;
    out += redactBare(s.slice(at, i)) + redactUrl(m[0]);
    at = i + m[0].length;
  }
  return out + redactBare(s.slice(at));
}

// ---------------------------------------------------------------------------
// redactTyped: a URL typed in the stream editor, hidden by the server's
// stricter rules (internal/redact/redact.go, URL), for the review step.

/** The network schemes (redact.NetworkScheme), lower case. */
const NETWORK_SCHEMES = new Set([
  'rtmp',
  'rtmps',
  'rtsp',
  'rtsps',
  'srt',
  'udp',
  'http',
  'https',
  'copy',
  'file',
  'rtmp+insecure',
  'rtmps+insecure',
  'rtsp+insecure',
  'rtsps+insecure',
  'http+insecure',
  'https+insecure',
]);
/** The RTMP family (redact.rtmpFamily): rtmp, rtmps, either with +insecure. */
const rtmpFamily = (scheme: string) => /^rtmps?(\+insecure)?$/i.test(scheme);
const networkScheme = (scheme: string) => NETWORK_SCHEMES.has(scheme.toLowerCase()) || rtmpFamily(scheme);
/** How deep URLs inside URLs are read (maxNest); one nested deeper is hidden whole. */
const MAX_NEST = 8;

const isLetter = (c: string | undefined) => c !== undefined && /[A-Za-z]/.test(c);
const schemeChar = (c: string | undefined) => c !== undefined && /[A-Za-z0-9+.-]/.test(c);

/** v percent-decoded once, with, for each character of the result and its end, where it is written in v. */
function decodeAt(v: string): { d: string; at: number[] } {
  let d = '';
  const at: number[] = [];
  for (let i = 0; i < v.length; ) {
    const m = v[i] === '%' ? /^[0-9A-Fa-f]{2}/.exec(v.slice(i + 1, i + 3)) : null;
    at.push(i);
    if (m !== null) {
      d += String.fromCharCode(Number.parseInt(m[0], 16));
      i += 3;
    } else {
      d += v[i];
      i += 1;
    }
  }
  at.push(v.length);
  return { d, at };
}

/** text with each [a, b) of spans (sorted, apart) replaced by the mask. */
function maskSpans(text: string, spans: [number, number][]): string {
  let out = '';
  let at = 0;
  for (const [a, b] of [...spans].sort((x, y) => x[0] - y[0])) {
    if (a < at) continue;
    out += text.slice(at, a) + MASK;
    at = b;
  }
  return out + text.slice(at);
}

/** redact.RTMPKey on a stream name: its first 2 characters then the mask, or the mask for 2 or fewer. */
function cutName(name: string): string {
  if (name === MASK || name === `=${MASK}`) return name;
  const chars = [...name];
  if (chars.length <= 2) return MASK;
  const head = chars.slice(0, 2).join('');
  // An escape cut in half shows nothing of the key.
  return head.includes('%') ? MASK : head + MASK;
}

/** Rule 4's span of a resource's key in s[start, end): its last '/'-segment from its 3rd character, to end. */
function keySpan(s: string, start: number, end: number): [number, number] | null {
  const trimmed = s.slice(start, end).replace(/\/+$/, '');
  const key = trimmed.slice(trimmed.lastIndexOf('/') + 1);
  if (key === '') return null;
  let a = start + trimmed.length - key.length;
  if (key !== MASK && [...key].length > 2) for (const c of [...key].slice(0, 2)) a += c.length;
  return [a, end];
}

/**
 * Rule 4 in a stream ID's value (raw or escaped, read decoded): the key of
 * a read:/publish: resource, and after #!:: with m=publish… each r value's.
 */
function streamIdKeys(v: string): string {
  const { d, at } = decodeAt(v);
  const n = d.startsWith('#!::') ? 4 : 0;
  const body = d.slice(n);
  const spans: [number, number][] = [];
  const pre = /^(read|publish):/i.exec(body);
  if (pre !== null) {
    const start = pre[0].length;
    const stop = body.slice(start).search(/[:?]/);
    const sp = keySpan(body, start, stop < 0 ? body.length : start + stop);
    if (sp !== null) spans.push(sp);
  }
  if (n > 0) {
    let publish = false;
    const rs: [number, number][] = [];
    let off = 0;
    for (const kv of body.split(',')) {
      const eq = kv.indexOf('=');
      if (eq > 0) {
        const k = kv.slice(0, eq);
        const val = kv.slice(eq + 1);
        if (k.toLowerCase() === 'm') publish = publish || val.toLowerCase().startsWith('publish');
        if (k.toLowerCase() === 'r') {
          const a = off + eq + 1;
          const q = val.indexOf('?');
          rs.push([a, q < 0 ? a + val.length : a + q]);
        }
      }
      off += kv.length + 1;
    }
    if (publish)
      for (const [a, b] of rs) {
        const sp = keySpan(body, a, b);
        if (sp !== null) spans.push(sp);
      }
  }
  return maskSpans(
    v,
    spans.map(([a, b]) => [at[n + a] ?? v.length, at[n + b] ?? v.length]),
  );
}

/**
 * The URL nested in part (a query piece, a path, a fragment), as the
 * server's findNested finds it once the part is decoded: a scheme and
 * "://" to the end of the part, or a bare "://" with an '@' or '=' after
 * it. raw: written as it is, with a scheme. value: where the value that
 * holds it starts (after the last '/' or '=' before it).
 */
function findNested(part: string): { start: number; value: number; raw: boolean } | null {
  if (!part.includes('://') && !/%3[Aa]|%2[Ff]/.test(part)) return null;
  const { d, at } = decodeAt(part);
  const sign = Math.max(d.lastIndexOf('@'), d.lastIndexOf('='));
  for (let from = 0; ; ) {
    const i = d.indexOf('://', from);
    if (i < 0) return null;
    let a = i;
    while (a > from && schemeChar(d[a - 1])) a--;
    while (a < i && !isLetter(d[a])) a++;
    if (a < i || sign >= i + 3) {
      const head = d.slice(0, a);
      const v = Math.max(head.lastIndexOf('/'), head.lastIndexOf('=')) + 1;
      const start = at[a] ?? 0;
      const raw = a < i && (at[i + 3] ?? 0) - start === i + 3 - a;
      return { start, value: at[v] ?? 0, raw };
    }
    from = i + 1;
  }
}

/** part with its nested URL hidden: redacted where it stands when written as it is, else hidden whole. */
function hideNested(part: string, depth: number): string {
  const n = findNested(part);
  if (n === null) return part;
  if (n.raw && depth < MAX_NEST) return part.slice(0, n.start) + typed(part.slice(n.start), depth + 1);
  return part.slice(0, n.value) + MASK;
}

/** A query piece with rule 4 on a streamid value. */
function queryPiece(piece: string): string {
  const m = /^([^=%]*(?:%(?!3[Dd])[0-9A-Fa-f]{2}[^=%]*)*)(=|%3[Dd])(.*)$/.exec(piece);
  if (m === null || decodeAt(m[1] ?? '').d.toLowerCase() !== 'streamid') return piece;
  return `${m[1]}${m[2]}${streamIdKeys(m[3] ?? '')}`;
}

function typed(url: string, depth: number): string {
  const m = /^([A-Za-z][A-Za-z0-9+.-]*):([\s\S]*)$/.exec(url);
  if (m === null) return redactUrl(url.includes('://') ? hideNested(url, depth) : url);
  const scheme = m[1] ?? '';
  const rest = m[2] ?? '';
  const net = networkScheme(scheme);
  // Rule 6: no authority, so no rule could find a userinfo in the rest.
  if (net && rest !== '' && !rest.startsWith('//') && rest[0] !== '?' && rest[0] !== '#')
    return `${scheme.toLowerCase()}:${MASK}`;
  let authority: string | null = null;
  let tail = rest;
  if (rest.startsWith('//')) {
    const end = rest.slice(2).search(/[/?#]/);
    authority = end < 0 ? rest.slice(2) : rest.slice(2, 2 + end);
    tail = end < 0 ? '' : rest.slice(2 + end);
    if (net) {
      try {
        new URL(url);
      } catch {
        // When unsure it hides more.
        return `${scheme}://${MASK}`;
      }
      const host = authority.slice(authority.lastIndexOf('@') + 1);
      const pathEnd = tail.search(/[?#]/);
      const path = pathEnd < 0 ? tail : tail.slice(0, pathEnd);
      if (host === '' && path.includes('@')) return `${scheme.toLowerCase()}:${MASK}`;
    }
  } else if (!net || rest === '') return redactUrl(url);
  const hash = tail.indexOf('#');
  const beforeHash = hash < 0 ? tail : tail.slice(0, hash);
  const q = beforeHash.indexOf('?');
  let path = q < 0 ? beforeHash : beforeHash.slice(0, q);
  let query = q < 0 ? null : beforeHash.slice(q + 1);
  let frag = hash < 0 ? null : tail.slice(hash + 1);

  path = hideNested(path, depth);
  if (query !== null)
    query = query
      .split('&')
      .map((p) => queryPiece(hideNested(p, depth)))
      .join('&');
  if (frag !== null) {
    frag = hideNested(frag, depth);
    if (decodeAt(frag).d.startsWith('!::')) frag = streamIdKeys(`#${frag}`).slice(1);
  }
  // Rule 5: an RTMP stream key, the last path segment, cut to 2 characters.
  if (rtmpFamily(scheme)) {
    const trimmed = path.replace(/\/+$/, '');
    if (trimmed !== '') {
      const i = trimmed.lastIndexOf('/');
      path = trimmed.slice(0, i + 1) + cutName(trimmed.slice(i + 1));
    }
  }
  const out =
    `${scheme}:${authority === null ? '' : `//${authority}`}${path}` +
    `${query === null ? '' : `?${query}`}${frag === null ? '' : `#${frag}`}`;
  return redactUrl(out);
}

/**
 * A URL typed in the editor, hidden as the server hides it after the save
 * (redact.URL), so the review never shows more of it than the server
 * would. redactUrl is a second layer for text the server has already
 * redacted; this adds the server's stricter rules:
 * - rule 5: for the RTMP family (any case, +insecure too), the stream key
 *   (the last path segment) cut to its first 2 characters then xxxxx, or
 *   xxxxx alone for 2 or fewer; a key that is xxxxx or =xxxxx stays;
 * - rule 4: a read:/publish: resource's key in a streamid value, and each
 *   r value's key after #!:: with m=publish…, raw or escaped;
 * - rule 6: a network scheme then ':' and a rest that is not empty and does
 *   not start with //, ? or # becomes {scheme}:xxxxx;
 * - nested URLs: written as they are, each is hidden where it stands, down
 *   to 8 levels; percent-escaped (any scheme, or a bare :// with '@' or '='
 *   after it), the value that holds it is hidden whole (?url=xxxxx), which
 *   hides more than the server, never less.
 * A network URL that does not parse becomes {scheme}://xxxxx.
 */
export function redactTyped(url: string): string {
  return typed(url, 0);
}
