import type { QueryClient } from '@tanstack/react-query';
import { ApiError, api } from '../../api/client';
import { keyOf, type QueryKeyTail, queryClient, type SessionList, type Stream } from '../../api/queries';
import type { components } from '../../api/schema';
import { currentSession } from '../../api/session';

/**
 * A stream's writes (R-CN13): save with If-Match, make a runtime stream
 * permanent, kick its publisher, delete, and reload the config from disk.
 * Each write marks the reads it changed stale, so the page shows what the
 * server now holds (M-23: the raw record and /resolved both).
 */

export type Outcome = components['schemas']['Outcome'];
export type Applied = Outcome['applied'];
type PutResult = components['schemas']['PutStreamResult'];

const seg = encodeURIComponent;
const streamPath = (name: string) => `/api/v1/streams/${seg(name)}`;

const NAME_RE = /^[a-z0-9][a-z0-9-]{0,62}$/;
const DEVICE_NAMES = new Set([
  'con',
  'prn',
  'aux',
  'nul',
  ...Array.from({ length: 9 }, (_, i) => `com${i + 1}`),
  ...Array.from({ length: 9 }, (_, i) => `lpt${i + 1}`),
]);

/** spec.ValidName: ^[a-z0-9][a-z0-9-]{0,62}$ and not a Windows device name. */
export function validName(n: string): boolean {
  return NAME_RE.test(n) && !DEVICE_NAMES.has(n);
}

export const NAME_RULE =
  'Use 1 to 63 lower-case letters, digits and hyphens, starting with a letter or a digit. con, prn, aux, nul, com1 to com9 and lpt1 to lpt9 are taken by Windows.';

/** The outcome toast of each applied value (R-CN13, M-4). */
export const OUTCOME_TEXT: Record<Applied, string> = {
  created: 'Saved: applied as created',
  started: 'Enabled: the stream started',
  stopped: 'Disabled: the stream stopped',
  unchanged: 'Saved: applied as unchanged',
  metadata: 'Saved: only the title, the description or the tags changed. Nothing that runs was touched.',
  outputs: 'Saved: applied as outputs',
  live: 'Saved: applied as live',
  rebuild: 'Saved: applied as rebuild. Its viewers reconnected.',
  deleted: 'Saved: applied as deleted',
};

/**
 * Marks the reads under each tail stale in client (the app's by default;
 * a component passes its provider's) and waits for the active ones.
 */
async function invalidate(client: QueryClient, ...tails: QueryKeyTail[]): Promise<void> {
  const s = currentSession();
  if (s === null) return;
  await Promise.all(tails.map((t) => client.invalidateQueries({ queryKey: keyOf(s, t) })));
}

/** Marks every read of name stale, and the lists that show it. */
export async function refreshStream(name: string, client: QueryClient = queryClient): Promise<void> {
  await invalidate(client, ['stream', name], ['resolved', name], ['status'], ['streams']);
}

/** PUT doc as name's document; etag goes as If-Match when set. */
export async function saveStream(
  name: string,
  doc: Stream,
  etag: string | undefined,
  client: QueryClient = queryClient,
): Promise<{ stream: Stream; applied: Applied }> {
  const r = await api<PutResult>(streamPath(name), {
    method: 'PUT',
    json: doc,
    ...(etag === undefined ? {} : { ifMatch: etag }),
  });
  await refreshStream(name, client);
  return { stream: r.data.stream, applied: r.data.applied };
}

/**
 * Writes a runtime stream's resolved document as a configured stream. A
 * runtime stream has no stored document, so only a PUT without If-Match
 * passes (* or a tag is 412). Its masks resolve against what it runs.
 */
export async function makePermanent(name: string, resolved: Stream, client: QueryClient = queryClient): Promise<void> {
  await saveStream(name, resolved, undefined, client);
}

/** Ends every publish session of name; resolves to how many were ended. */
export async function kickPublisher(name: string, client: QueryClient = queryClient): Promise<number> {
  const q = new URLSearchParams({ direction: 'publish', stream: name, limit: '100' });
  let n = 0;
  try {
    const { data } = await api<SessionList>(`/api/v1/sessions?${q}`);
    for (const s of data.sessions) {
      if (s.stream !== name || s.direction !== 'publish') continue;
      try {
        await api(`/api/v1/sessions/${seg(s.id)}`, { method: 'DELETE' });
        n++;
      } catch (err) {
        // A session that ended meanwhile is gone already.
        if (!(err instanceof ApiError && err.status === 404)) throw err;
      }
    }
  } finally {
    // Even after a failure partway, the sessions already kicked are gone.
    await invalidate(client, ['sessions'], ['status']);
  }
  return n;
}

/**
 * POST /restart: the server ends name's running generation and builds it
 * again. It answers before the stream is up, so what it answers is not
 * kept; the states are read again, after a refusal too.
 */
export async function restartStream(name: string, client: QueryClient = queryClient): Promise<void> {
  try {
    await api(`${streamPath(name)}/restart`, { method: 'POST' });
  } finally {
    void refreshStream(name, client);
  }
}

/** DELETE name with If-Match. */
export async function deleteStream(
  name: string,
  etag: string | undefined,
  client: QueryClient = queryClient,
): Promise<void> {
  await api(streamPath(name), { method: 'DELETE', ...(etag === undefined ? {} : { ifMatch: etag }) });
  await invalidate(client, ['streams'], ['status']);
  // Its own reads are marked stale without a refetch: the page leaves for Streams.
  const s = currentSession();
  if (s !== null)
    await Promise.all(
      [
        ['stream', name],
        ['resolved', name],
      ].map((t) => client.invalidateQueries({ queryKey: keyOf(s, t), refetchType: 'none' })),
    );
}

/** POST /reload: the server reads the config file again (after 409 config_changed). */
export async function reloadFromDisk(name: string, client: QueryClient = queryClient): Promise<void> {
  await api('/api/v1/reload', { method: 'POST' });
  await Promise.all([refreshStream(name, client), invalidate(client, ['config'], ['config-status'])]);
}

/** A 422's field paths, normalised: inputs[0].url is inputs.0.url. */
const FIELD_RE =
  /(?:^|[\s:])((?:name|title|description|tags|disabled|template|inputs|layout|audio_language|transcode|thumbnail|dvr|live|outputs|playback_policy)(?:\[\d+\])?(?:\.[a-z_]+(?:\[\d+\]|\["[^"\s]+"\])?)*):\s/;

/**
 * The field path a 422 error text names, or null. A header is written
 * inputs[0].headers["X-A"] (spec.HeaderField) and read as
 * inputs.0.headers.X-A, its name kept whole, dots included.
 */
export function fieldOf(text: string): string | null {
  const m = FIELD_RE.exec(text);
  if (m?.[1] === undefined) return null;
  return m[1].replace(/\[(\d+)\]/g, '.$1').replace(/\["([^"\s]+)"\]/g, '.$1');
}

/**
 * Each error assigned to the nearest field the form has: the path itself,
 * else its closest parent (outputs.push.0.url goes to outputs). Errors no
 * field takes stay in the list only.
 */
export function errorsByField(errors: readonly string[], fields: readonly string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const e of errors) {
    let path = fieldOf(e);
    // A header's name may hold dots: its parent is the input's headers.
    const header = path === null ? null : /^(inputs\.\d+\.headers)\./.exec(path);
    while (path !== null) {
      if (fields.includes(path)) {
        out[path] = out[path] === undefined ? e : `${out[path]} ${e}`;
        break;
      }
      if (header?.[1] !== undefined && path.startsWith(`${header[1]}.`)) {
        path = header[1];
        continue;
      }
      const i = path.lastIndexOf('.');
      path = i < 0 ? null : path.slice(0, i);
    }
  }
  return out;
}

/**
 * The toast of a save's answer. A stream disabled before and after
 * answers stopped too (the server stops what does not run); that reads
 * as a save, not as a stop.
 */
export function outcomeText(applied: Applied, before: Stream, after: Stream): string {
  if (applied === 'stopped' && before.disabled === true && after.disabled === true)
    return 'Saved: the stream stays disabled.';
  return OUTCOME_TEXT[applied];
}
