/**
 * A typed server address (R-CN6): [http://|https://]host:port, the host
 * IPv4, IPv6 in brackets or a DNS name of [A-Za-z0-9.-], lower-cased, the
 * port 1 to 65535 and required, with no path, query, userinfo or trailing
 * '/'. The scheme defaults to http. contract/servers-cases.json holds the
 * cases osconsole's Go parser shares.
 */
export const ADDRESS_ERROR = 'the address is not [http:// or https://]host:port';

const SHAPE = /^(?:(https?):\/\/)?(\[[0-9A-Fa-f:.]+\]|[A-Za-z0-9.-]+):([0-9]{1,5})$/;

/** The address as scheme://host:port, or the rule it breaks (never the text). */
export function parseAddress(text: string): { url: string } | { error: string } {
  const m = SHAPE.exec(text.trim());
  if (m === null) return { error: ADDRESS_ERROR };
  const [, scheme = 'http', rawHost = '', rawPort = ''] = m;
  const port = Number(rawPort);
  if (port < 1 || port > 65535) return { error: ADDRESS_ERROR };
  const host = rawHost.toLowerCase();
  if (host.startsWith('[')) {
    // The browser's own parser decides what an IPv6 literal is.
    try {
      new URL(`http://${host}/`);
    } catch {
      return { error: ADDRESS_ERROR };
    }
  }
  return { url: `${scheme}://${host}:${port}` };
}
