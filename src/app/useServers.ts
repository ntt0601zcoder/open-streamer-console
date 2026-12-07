import { useEffect, useState } from 'react';
import { parseAddress } from '../api/address';
import type { ServerChoice } from '../api/session';
import { anySignal } from '../api/signals';

/**
 * The servers the login page offers (R-CN6's picker rule), from the
 * console's own ./config.json:
 *
 * - embedded ({"mode":"embedded"}): "This server", the page's own origin,
 *   and never a list, even if the document held one;
 * - standalone ({"mode":"standalone","servers":[…]}): osconsole's env
 *   list, each entry checked again (name and address grammar);
 * - a 404 is osconsole refusing an unlisted Host (M-19): standalone, no
 *   list, and a notice saying how to fix it (N-7);
 * - anything else unreadable: standalone, no list, and a notice.
 *
 * "Other address…" and the recently typed addresses are the picker's
 * own, so they are offered in every case.
 */
export type ServersMode = 'embedded' | 'standalone';

export interface Servers {
  mode: ServersMode;
  choices: ServerChoice[];
  loading: boolean;
  /** Why no list is offered, for the picker to say; null when there is nothing to say. */
  notice: string | null;
}

export const CONFIG_TIMEOUT_MS = 10_000;
export const MAX_LISTED = 32;

/** The notice for a standalone console whose list osconsole won't serve to this Host (N-7). */
export function listNotServed(host: string): string {
  return `This console's server list isn't served for the host name ${host}. Start osconsole with -hosts ${host}, or open it by its IP address.`;
}

export const LIST_UNREADABLE = "This console couldn't read its server list. Choose Other address… and type one.";

const NAME = /^[A-Za-z0-9 ._-]{1,40}$/;

const LOADING: Servers = { mode: 'standalone', choices: [], loading: true, notice: null };

/** Whether url's origin is this page's. */
export function sameOrigin(url: string): boolean {
  try {
    return new URL(url).origin === location.origin;
  } catch {
    return false;
  }
}

/** "This server": the page's own origin, which serves the API when the console is embedded. */
export function thisServer(): ServerChoice {
  return { name: null, url: location.origin, sameOrigin: true, kind: 'this' };
}

/** A typed address (already canonical, from parseAddress) as a server choice. */
export function typedServer(url: string): ServerChoice {
  return { name: null, url, sameOrigin: sameOrigin(url), kind: 'typed' };
}

/**
 * The listed servers of a standalone document. An entry that breaks
 * R-CN6's grammar is dropped, and so is one whose name or address repeats
 * an earlier entry's.
 */
function listed(servers: unknown): ServerChoice[] {
  if (!Array.isArray(servers)) return [];
  const out: ServerChoice[] = [];
  const names = new Set<string>();
  const urls = new Set<string>();
  for (const s of servers) {
    if (out.length === MAX_LISTED) break;
    if (typeof s !== 'object' || s === null) continue;
    const { name, url } = s as Record<string, unknown>;
    if (typeof name !== 'string' || typeof url !== 'string' || !NAME.test(name)) continue;
    const parsed = parseAddress(url);
    // A repeated name, or a repeated address (whose option could never be picked), is dropped.
    if (!('url' in parsed) || parsed.url !== url || names.has(name.toLowerCase()) || urls.has(url)) continue;
    names.add(name.toLowerCase());
    urls.add(url);
    out.push({ name, url, sameOrigin: sameOrigin(url), kind: 'listed' });
  }
  return out;
}

/** The mode and choices of a config.json document, or null when it is not one. */
export function serversOf(doc: unknown): Servers | null {
  if (typeof doc !== 'object' || doc === null) return null;
  const d = doc as Record<string, unknown>;
  if (d.mode === 'embedded') return { mode: 'embedded', choices: [thisServer()], loading: false, notice: null };
  if (d.mode === 'standalone') return { mode: 'standalone', choices: listed(d.servers), loading: false, notice: null };
  return null;
}

const unreadable = (): Servers => ({ mode: 'standalone', choices: [], loading: false, notice: LIST_UNREADABLE });

/** Reads ./config.json next to the page; never rejects. */
export async function loadServers(signal?: AbortSignal): Promise<Servers> {
  const timeout = AbortSignal.timeout(CONFIG_TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(new URL('config.json', document.baseURI).href, {
      cache: 'no-cache',
      credentials: 'same-origin',
      signal: signal === undefined ? timeout : anySignal([signal, timeout]),
    });
  } catch {
    return unreadable();
  }
  if (res.status === 404) {
    void res.body?.cancel().catch(() => {});
    return { mode: 'standalone', choices: [], loading: false, notice: listNotServed(location.hostname) };
  }
  if (!res.ok) {
    void res.body?.cancel().catch(() => {});
    return unreadable();
  }
  try {
    return serversOf(await res.json()) ?? unreadable();
  } catch {
    return unreadable();
  }
}

/** The servers to offer, read once per mount; loading until config.json has answered. */
export function useServers(): Servers {
  const [servers, setServers] = useState<Servers>(LOADING);
  useEffect(() => {
    const ac = new AbortController();
    void loadServers(ac.signal).then((s) => {
      if (!ac.signal.aborted) setServers(s);
    });
    return () => ac.abort();
  }, []);
  return servers;
}
