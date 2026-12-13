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
