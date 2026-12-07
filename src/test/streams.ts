import type { ConfigStatus, Status, StreamList, Webhooks } from '../api/queries';

/** A stream's status document with every required field, overridden by o. */
export function status(name: string, o: Partial<Status> = {}): Status {
  return {
    name,
    state: 'running',
    active_input: 0,
    generation: 1,
    input_switches: 0,
    inputs: [`rtmp://src.example/${name}`],
    outputs: {},
    rebuilds: 0,
    restarts: 0,
    served: [name],
    sessions: {},
    since: '2026-12-07T08:00:00Z',
    tracks: [],
    ...o,
  };
}

/** /streams with configured names and runtime streams. */
export function streamList(
  streams: { name: string; disabled?: boolean; template?: string }[],
  runtime: { name: string; template: string }[] = [],
): StreamList {
  return {
    streams,
    runtime: runtime.map((r) => ({ ...r, since: '2026-12-07T08:00:00Z' })),
  };
}

/** A config status with nothing to report, overridden by o. */
export function configStatus(o: Partial<ConfigStatus> = {}): ConfigStatus {
  return {
    etag: '"c1"',
    loaded_at: '2026-12-07T08:00:00Z',
    load_errors: [],
    restart_required: [],
    stale: false,
    ...o,
  };
}

/** A webhooks status with no targets, overridden by o. */
export function webhooks(o: Partial<Webhooks> = {}): Webhooks {
  return { events: { dropped: 0, published: 0 }, targets: [], ...o };
}
