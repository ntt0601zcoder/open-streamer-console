/**
 * A typed server address (R-CN6): [http://|https://]host:port, written
 * back as scheme://host:port. contract/servers-cases.json holds the cases
 * osconsole's Go parser shares, and its _comment states these rules:
 *
 * - only ASCII white space is trimmed (not U+FEFF or U+00A0);
 * - the scheme is http or https in any case, written lower-case, and
 *   defaults to http;
 * - the host is lower-cased and is one of:
 *   - an IPv6 literal in brackets, kept as typed (never made canonical),
 *     with no zone;
 *   - a dotted quad, when it is only digits and dots: four octets of 0 to
 *     255 with no leading zero;
 *   - a DNS name: labels of letters, digits and '-', 1 to 63 each, not
 *     starting or ending with '-', no empty label or trailing dot, at
 *     most 253 characters, and a last label that is no number (all
 *     digits, or 0x and hex digits): a browser's URL parser reads such a
 *     host as IPv4 and refuses it;
 * - the port is 1 to 65535, required, and loses leading zeros;
 * - there is no path, query, userinfo or trailing '/'.
 */
export const ADDRESS_ERROR = 'the address is not [http:// or https://]host:port';

const SHAPE = /^(?:([A-Za-z]+):\/\/)?(\[[0-9A-Fa-f:.]+\]|[A-Za-z0-9.-]+):([0-9]{1,5})$/;
const ASCII_SPACE = /^[ \t\n\v\f\r]+|[ \t\n\v\f\r]+$/g;
const OCTET = /^(?:0|[1-9][0-9]{0,2})$/;
const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
// A last label the WHATWG host parser takes for an IPv4 number ("ends in a
// number"), on a lower-cased host.
const NUMERIC = /^(?:[0-9]+|0x[0-9a-f]*)$/;

function validHost(host: string): boolean {
  if (host.startsWith('[')) {
    // The browser's own parser decides what an IPv6 literal is.
    try {
      new URL(`http://${host}/`);
      return true;
    } catch {
      return false;
    }
  }
  if (/^[0-9.]+$/.test(host)) {
    const parts = host.split('.');
    return parts.length === 4 && parts.every((p) => OCTET.test(p) && Number(p) <= 255);
  }
  const labels = host.split('.');
  return host.length <= 253 && labels.every((l) => LABEL.test(l)) && !NUMERIC.test(labels[labels.length - 1] ?? '');
}

/** The address as scheme://host:port, or the rule it breaks (never the text). */
export function parseAddress(text: string): { url: string } | { error: string } {
  const m = SHAPE.exec(text.replace(ASCII_SPACE, ''));
  if (m === null) return { error: ADDRESS_ERROR };
  const [, rawScheme = 'http', rawHost = '', rawPort = ''] = m;
  const scheme = rawScheme.toLowerCase();
  const port = Number(rawPort);
  const host = rawHost.toLowerCase();
  if ((scheme !== 'http' && scheme !== 'https') || port < 1 || port > 65535 || !validHost(host)) {
    return { error: ADDRESS_ERROR };
  }
  return { url: `${scheme}://${host}:${port}` };
}
