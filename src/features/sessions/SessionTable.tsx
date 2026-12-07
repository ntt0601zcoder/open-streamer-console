import { useQueryClient } from '@tanstack/react-query';
import { type FormEvent, memo, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'wouter';
import { ApiError, api } from '../../api/client';
import { keyOf, type SessionList, type SessionsFilter, useSession, useSessions } from '../../api/queries';
import { useCan } from '../../app/useCan';
import { Button } from '../../ui/Button';
import { ConfirmDialog } from '../../ui/ConfirmDialog';
import { ErrorBanner } from '../../ui/ErrorBanner';
import { formatBytes, formatDateTime, formatDuration } from '../../ui/format';
import { useAnnounce, useToast } from '../../ui/Toasts';
import './sessions.css';

export type SessionRecord = SessionList['sessions'][number];
type Output = NonNullable<SessionsFilter['output']>;
type Direction = NonNullable<SessionsFilter['direction']>;

/** The most sessions one read lists (the server's default); total counts the rest. */
export const SESSION_LIMIT = 1000;

export const TEXT = {
  confirmTitle: 'Kick session',
  confirmPlay: 'End this session? The viewer is refused for 60 s from that address; the token stays valid.',
  confirmPublish:
    'End this session? The publisher is refused for 60 s from that address, on every protocol; the token stays valid.',
  ended: 'This session already ended.',
  kicked: 'Session ended. Its address is refused for 60 s.',
  badStream: 'A stream name is 1 to 63 of a-z, 0-9 and -, and starts with a letter or digit.',
} as const;

const OUTPUTS: readonly Output[] = ['hls', 'dash', 'httpts', 'rtmp', 'rtsp', 'srt'];
const OUTPUT_LABEL: Record<Output, string> = {
  hls: 'HLS',
  dash: 'DASH',
  httpts: 'HTTP-TS',
  rtmp: 'RTMP',
  rtsp: 'RTSP',
  srt: 'SRT',
};
const DIRECTIONS: readonly Direction[] = ['play', 'publish'];

/** spec.ValidName: the pattern, and not a Windows device name. */
const NAME = /^[a-z0-9][a-z0-9-]{0,62}$/;
const DEVICE = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/;
export const validStream = (s: string) => NAME.test(s) && !DEVICE.test(s);

/**
 * The filter a hash query asks for (#/sessions?stream=cam1&output=hls&direction=play).
 * A value the server would refuse is left out, so a hand-typed link lists
 * everything rather than failing. The limit is always SESSION_LIMIT.
 */
export function filterOf(q: URLSearchParams): SessionsFilter {
  const f: SessionsFilter = { limit: SESSION_LIMIT };
  const stream = q.get('stream');
  if (stream !== null && validStream(stream)) f.stream = stream;
  const output = q.get('output');
  if (output !== null && (OUTPUTS as readonly string[]).includes(output)) f.output = output as Output;
  const direction = q.get('direction');
  if (direction !== null && (DIRECTIONS as readonly string[]).includes(direction)) f.direction = direction as Direction;
  return f;
}

/** "HLS", "RTMPS", "RTSP over TCP", "SRT, encrypted": the output, how it is carried. */
export function outputText(r: SessionRecord): string {
  const base = OUTPUT_LABEL[r.output];
  let s: string;
  switch (r.output) {
    case 'rtmp':
    case 'rtsp':
      s = r.secure ? `${base}S` : base;
      break;
    case 'srt':
      s = r.secure ? `${base}, encrypted` : base;
      break;
    case 'hls':
    case 'dash':
    case 'httpts':
      s = r.secure ? `${base} over HTTPS` : base;
      break;
  }
  if (r.transport !== undefined) s += ` over ${r.transport.toUpperCase()}`;
  if (r.srtp === true) s += ', SRTP';
  return s;
}

/** How long a session has gone on: from its start to when it last moved. */
function lengthOf(r: SessionRecord): string {
  return formatDuration((Date.parse(r.last_seen_at) - Date.parse(r.started_at)) / 1000);
}

/** The local time a session started; the date too when it is not today. */
function startedText(t: string): string {
  const full = formatDateTime(t);
  return full.slice(0, 10) === formatDateTime(new Date()).slice(0, 10) ? full.slice(11) : full;
}

function countText(shown: number, total: number): string {
  if (shown < total) return `Showing ${shown} of ${total}`;
  return total === 1 ? '1 session' : `${total} sessions`;
}

function sameRecord(a: SessionRecord, b: SessionRecord): boolean {
  return (
    a === b ||
    (a.id === b.id &&
      a.bytes === b.bytes &&
      a.last_seen_at === b.last_seen_at &&
      a.authorized === b.authorized &&
      a.token_id === b.token_id &&
      a.token_expires_at === b.token_expires_at &&
      a.remote === b.remote)
  );
}

/**
 * The token column: the token's ID (its tag, never the token) and its
 * expiry, "Verified" for a token without an ID, or "None".
 */
function TokenCell({ r }: { r: SessionRecord }) {
  if (!r.authorized) return <span className="sess-muted">None</span>;
  return (
    <>
      {r.token_id !== undefined ? <span className="mono">{r.token_id}</span> : 'Verified'}
      {r.token_expires_at !== undefined && (
        <span className="sess-sub">Expires {formatDateTime(r.token_expires_at)}</span>
      )}
    </>
  );
}

interface RowProps {
  r: SessionRecord;
  canKick: boolean;
  onKick(r: SessionRecord): void;
}

/** One session. A refresh every 5 s hands new objects; an unchanged session skips rendering. */
const Row = memo(
  function Row({ r, canKick, onKick }: RowProps) {
    return (
      <tr data-id={r.id}>
        <td className="sess-stream">
          <Link href={`/streams/${encodeURIComponent(r.stream)}`} className="mono">
            {r.served}
          </Link>
          {r.timeshift === true && <span className="badge">DVR</span>}
        </td>
        <td className="sess-dir">{r.direction === 'publish' ? 'Publish' : 'Play'}</td>
        <td className="sess-output">{outputText(r)}</td>
        <td className="sess-remote mono">{r.remote}</td>
        <td className="sess-token">
          <TokenCell r={r} />
        </td>
        <td className="sess-started">
          <time dateTime={r.started_at}>{startedText(r.started_at)}</time>
        </td>
        <td className="num sess-length">{lengthOf(r)}</td>
        <td className="num sess-bytes">{formatBytes(r.bytes)}</td>
        {canKick && (
          <td className="sess-actions">
            <Button
              variant="quiet"
              className="btn--compact"
              aria-label={`Kick ${r.remote} from ${r.served}`}
              onClick={() => onKick(r)}
            >
              Kick
            </Button>
          </td>
        )}
      </tr>
    );
  },
  (a, b) => a.canKick === b.canKick && a.onKick === b.onKick && sameRecord(a.r, b.r),
);

/**
 * The Sessions list (R-CN13): live play and publish sessions, read again
 * on the live feed's session events (every 5 s while it is down) while the
 * tab is visible, filtered by stream, output and
 * direction from the hash query, so a link (#/sessions?stream=cam1) opens
 * it filtered. One read lists at most 1000; the count says how many match
 * in all. Editors can kick a session after a confirm that says what the
 * server's 60 s hold does. A record never holds a token: the token column
 * shows its ID, the tag it was minted with.
 */
export function SessionTable() {
  const can = useCan();
  const announce = useAnnounce();
  const [params, setParams] = useSearchParams();
  const filter = useMemo(() => filterOf(params), [params]);
  const q = useSessions(filter, { live: true });
  const streamId = useId();
  const [draft, setDraft] = useState(filter.stream ?? '');
  const [draftError, setDraftError] = useState<string | undefined>();
  const [kicking, setKicking] = useState<SessionRecord | null>(null);

  // A link to another stream's sessions, followed while on the page, fills the field anew.
  useEffect(() => {
    setDraft(filter.stream ?? '');
    setDraftError(undefined);
  }, [filter.stream]);

  const set = (k: 'stream' | 'output' | 'direction', v: string) =>
    setParams(
      (p) => {
        const n = new URLSearchParams(p);
        if (v === '') n.delete(k);
        else n.set(k, v);
        return n;
      },
      { replace: true },
    );

  const applyStream = (e?: FormEvent) => {
    e?.preventDefault();
    const v = draft.trim();
    if (v !== '' && !validStream(v)) {
      setDraftError(TEXT.badStream);
      return;
    }
    setDraftError(undefined);
    if (v !== (filter.stream ?? '')) set('stream', v);
  };

  const data = q.data;
  const rows = data?.sessions;
  const count = data === undefined ? '' : countText(data.sessions.length, data.total);
  const filterKey = `${filter.stream ?? ''}\n${filter.output ?? ''}\n${filter.direction ?? ''}`;
  // The count is said once the list of a new filter arrives: not on mount, not on a refresh.
  const saidFor = useRef(filterKey);
  useEffect(() => {
    if (data === undefined || saidFor.current === filterKey) return;
    saidFor.current = filterKey;
    announce(count);
  }, [data, filterKey, count, announce]);

  const onKick = useCallback((r: SessionRecord) => setKicking(r), []);
  const filtered = filter.stream !== undefined || filter.output !== undefined || filter.direction !== undefined;
  const clear = () => {
    setDraft('');
    setDraftError(undefined);
    setParams(new URLSearchParams(), { replace: true });
  };
  const cols = can.write ? 9 : 8;

  return (
    <div className="sessions">
      <div className="toolbar sess-toolbar">
        <form className="sess-stream-form" onSubmit={applyStream} noValidate>
          <label className="toolbar-field" htmlFor={streamId}>
            <span>Stream</span>
          </label>
          <input
            id={streamId}
            className="input input--mono sess-stream-input"
            placeholder="All streams"
            autoComplete="off"
            spellCheck={false}
            enterKeyHint="search"
            value={draft}
            aria-invalid={draftError !== undefined || undefined}
            aria-describedby={draftError !== undefined ? `${streamId}-err` : undefined}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => applyStream()}
          />
          {draftError !== undefined && (
            <p className="field-error sess-stream-error" id={`${streamId}-err`}>
              {draftError}
            </p>
          )}
        </form>
        <label className="toolbar-field">
          <span>Output</span>
          <select className="input" value={filter.output ?? ''} onChange={(e) => set('output', e.target.value)}>
            <option value="">All outputs</option>
            {OUTPUTS.map((o) => (
              <option key={o} value={o}>
                {OUTPUT_LABEL[o]}
              </option>
            ))}
          </select>
        </label>
        <label className="toolbar-field">
          <span>Direction</span>
          <select className="input" value={filter.direction ?? ''} onChange={(e) => set('direction', e.target.value)}>
            <option value="">Play and publish</option>
            <option value="play">Play</option>
            <option value="publish">Publish</option>
          </select>
        </label>
        <p className="toolbar-count">{count}</p>
      </div>

      {q.error !== null && <ErrorBanner error={q.error} onRetry={() => void q.refetch()} />}

      {rows === undefined ? (
        q.error === null && (
          <p className="page-note" aria-busy="true">
            Reading the sessions…
          </p>
        )
      ) : (
        <div className="table-wrap">
          <table className="table sess-table">
            <caption className="visually-hidden">Sessions</caption>
            <thead>
              <tr>
                <th scope="col">Stream</th>
                <th scope="col" className="sess-dir">
                  Direction
                </th>
                <th scope="col" className="sess-output">
                  Output
                </th>
                <th scope="col">Address</th>
                <th scope="col" className="sess-token">
                  Token
                </th>
                <th scope="col" className="sess-started">
                  Started
                </th>
                <th scope="col" className="num sess-length">
                  Length
                </th>
                <th scope="col" className="num sess-bytes">
                  Bytes
                </th>
                {can.write && (
                  <th scope="col">
                    <span className="visually-hidden">Actions</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={cols} className="table-empty">
                    {filtered ? (
                      <span className="table-empty-line">
                        No session matches this filter.
                        <Button variant="secondary" onClick={clear}>
                          Clear the filter
                        </Button>
                      </span>
                    ) : (
                      'No one is playing or publishing right now.'
                    )}
                  </td>
                </tr>
              ) : (
                rows.map((r) => <Row key={r.id} r={r} canKick={can.write} onKick={onKick} />)
              )}
            </tbody>
          </table>
        </div>
      )}

      {kicking !== null && <KickDialog r={kicking} onDone={() => setKicking(null)} />}
    </div>
  );
}

/**
 * Ends a session (DELETE /api/v1/sessions/{id}) after a confirm, then
 * reads the list again. A 404 means it ended meanwhile: said, not shown
 * as an error. Any other refusal stays in the dialog.
 */
function KickDialog({ r, onDone }: { r: SessionRecord; onDone(): void }) {
  const toast = useToast();
  const session = useSession();
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const alive = useRef(true);
  useEffect(
    () => () => {
      alive.current = false;
    },
    [],
  );

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/v1/sessions/${encodeURIComponent(r.id)}`, { method: 'DELETE' });
      toast({ text: TEXT.kicked });
    } catch (err) {
      if (!(err instanceof ApiError && err.status === 404)) {
        if (alive.current) {
          setError(err);
          setBusy(false);
        }
        return;
      }
      toast({ text: TEXT.ended, tone: 'warn' });
    }
    // One invalidation: this list reads again at once, and every other sessions read
    // (the rundown's count) when next used.
    if (session !== null) void client.invalidateQueries({ queryKey: keyOf(session, ['sessions']) });
    if (alive.current) onDone();
  };

  return (
    <ConfirmDialog
      open={session !== null}
      title={TEXT.confirmTitle}
      confirmLabel="End session"
      danger
      busy={busy}
      onConfirm={() => void confirm()}
      onCancel={onDone}
    >
      <p>{r.direction === 'publish' ? TEXT.confirmPublish : TEXT.confirmPlay}</p>
      <dl className="sess-facts">
        <dt>Stream</dt>
        <dd className="mono">{r.served}</dd>
        <dt>{r.direction === 'publish' ? 'Published over' : 'Playing over'}</dt>
        <dd>{outputText(r)}</dd>
        <dt>Address</dt>
        <dd className="mono">{r.remote}</dd>
      </dl>
      {error !== null && <ErrorBanner error={error} />}
    </ConfirmDialog>
  );
}
