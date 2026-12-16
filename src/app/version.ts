import { version } from '../../package.json';
import type { Session } from '../api/session';

/** The console's own version, shown in the slate's menu beside the server's (R-CN18). */
export const CONSOLE_VERSION: string = version;

/** The major of an x.y.z version (a leading v allowed), or null for anything else (a dev build). */
export function majorOf(v: string): number | null {
  const m = /^v?(\d+)\.\d+\.\d+(?:[-+].*)?$/.exec(v.trim());
  return m === null ? null : Number(m[1]);
}

/** Whether the console and the server differ in major version; an unreadable version is no mismatch. */
export function versionsDiffer(server: string, console = CONSOLE_VERSION): boolean {
  const a = majorOf(console);
  const b = majorOf(server);
  return a !== null && b !== null && a !== b;
}

type Endpoints = Session['endpoints'];

/** The media listeners, by port and app only (never an address): "HTTP 8080, RTMP 1935/live", or "none". */
export function listenersText(e: Endpoints): string {
  const parts: string[] = [];
  const add = (label: string, port: number | undefined, app?: string) => {
    if (port !== undefined)
      parts.push(app === undefined || app === '' ? `${label} ${port}` : `${label} ${port}/${app}`);
  };
  add('HTTP', e.http);
  add('HTTPS', e.https);
  add('RTMP', e.rtmp, e.rtmp_app);
  add('RTMPS', e.rtmps, e.rtmp_app);
  add('RTSP', e.rtsp, e.rtsp_app);
  add('RTSPS', e.rtsps, e.rtsp_app);
  add('SRT', e.srt, e.srt_app);
  return parts.length === 0 ? 'none' : parts.join(', ');
}
