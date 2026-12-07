/** What a hidden value becomes, as on the server (redact.Mask). */
export const MASK = 'xxxxx';

const SECRET_PARTS = [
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
const SECRET_NAMES = ['key', 'pw', 'sig', 'auth', 'authbasic', 'hash', 'hdnts', 'hdnea', 'cred', 'sid'];

/**
 * Whether a query or stream-ID name names a credential: the server's
 * redact.SecretName words (token, pass, secret, …), any case.
 */
export function secretName(name: string): boolean {
  const n = name.toLowerCase();
  return SECRET_PARTS.some((p) => n.includes(p)) || SECRET_NAMES.includes(n) || n.endsWith('key');
}

// userinfo: scheme://<anything but / ? # @>@
const USERINFO = /^([A-Za-z][A-Za-z0-9+.-]*:\/\/)[^/?#@]*@/;
// name=value, where the name starts the text or follows a separator, raw
// or percent-escaped, and the value runs to the next separator. That
// covers a query, and an SRT stream ID raw or escaped (?streamid=#!::r=a/b?token=t,m=publish).
const PAIR =
  /(^|[?&,;:#/]|%3[Ff]|%26|%2[Cc]|%3[Bb]|%3[Aa]|%23|%2[Ff])([A-Za-z0-9_.-]+)(=|%3[Dd])((?:(?!%26|%2[Cc]|%3[Bb]|%23|%3[Ff])[^&,;#?\s])*)/g;

/**
 * u with every secret value masked (R-CN9): the userinfo, and the value of
 * each pair whose name is a credential (token=, passphrase=, …), in the
 * query, the path, the fragment and an SRT stream ID, raw or escaped. It is
 * idempotent, and text that is no URL comes back masked the same way.
 */
export function redactUrl(u: string): string {
  const s = u.replace(USERINFO, `$1${MASK}@`);
  const re = new RegExp(PAIR.source, 'g');
  let out = '';
  let at = 0;
  for (let m = re.exec(s); m !== null; m = re.exec(s)) {
    const [whole, sep = '', name = '', eq = ''] = m;
    const valueAt = m.index + sep.length + name.length + eq.length;
    if (secretName(name)) {
      out += s.slice(at, valueAt) + MASK;
      at = m.index + whole.length;
    } else {
      // A plain value is read again: a pair may hide inside it (r=live/token=t).
      re.lastIndex = valueAt;
    }
  }
  return out + s.slice(at);
}
