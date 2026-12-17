import { version } from '../../package.json';
import type { Session } from '../api/session';

/** The console's own version, shown in the slate's menu beside the server's (R-CN18). */
export const CONSOLE_VERSION: string = version;

/** The x.y.z parts of a version (a leading v and a suffix allowed), or null for anything else (a dev build). */
function partsOf(v: string): [number, number, number] | null {
  const m = /^v?(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/.exec(v.trim());
  return m === null ? null : [Number(m[1]), Number(m[2]), Number(m[3])];
}

/** The major of an x.y.z version (a leading v allowed), or null for anything else (a dev build). */
export function majorOf(v: string): number | null {
  return partsOf(v)?.[0] ?? null;
}

/** Whether the console and the server differ in major version; an unreadable version is no mismatch. */
export function versionsDiffer(server: string, console = CONSOLE_VERSION): boolean {
  return versionNote(server, console) === 'differ';
}

/**
 * What the user menu says about the two versions: 'differ' (a warning) for another major, 'newer' (a softer
 * note) when the console is ahead of the server in the minor or the patch, as it may call what the server
 * lacks, else null. A server ahead of the console is no note, nor is an unreadable version (a dev build).
 */
export function versionNote(server: string, console = CONSOLE_VERSION): 'differ' | 'newer' | null {
  const c = partsOf(console);
  const s = partsOf(server);
  if (c === null || s === null) return null;
  if (c[0] !== s[0]) return 'differ';
  if (c[1] !== s[1]) return c[1] > s[1] ? 'newer' : null;
  return c[2] > s[2] ? 'newer' : null;
}

type Endpoints = Session['endpoints'];

/** The media listeners in a fixed order, each with its label and its port/app (never an address). */
export function listenerParts(e: Endpoints): { label: string; value: string }[] {
  const parts: { label: string; value: string }[] = [];
  const add = (label: string, port: number | undefined, app?: string) => {
    if (port !== undefined)
      parts.push({ label, value: app === undefined || app === '' ? `${port}` : `${port}/${app}` });
  };
  add('HTTP', e.http);
  add('HTTPS', e.https);
  add('RTMP', e.rtmp, e.rtmp_app);
  add('RTMPS', e.rtmps, e.rtmp_app);
  add('RTSP', e.rtsp, e.rtsp_app);
  add('RTSPS', e.rtsps, e.rtsp_app);
  add('SRT', e.srt, e.srt_app);
  return parts;
}
