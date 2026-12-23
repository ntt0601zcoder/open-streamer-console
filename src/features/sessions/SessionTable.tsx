import { useQueryClient } from '@tanstack/react-query';
import { type FormEvent, memo, type ReactNode, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'wouter';
import { ApiError, api } from '../../api/client';
import type { TokenKind } from '../../api/contract';
import { invalidate, type SessionList, type SessionsFilter, useSession, useSessions } from '../../api/queries';
import { useCan } from '../../app/useCan';
import { Button } from '../../ui/Button';
import { ConfirmDialog } from '../../ui/ConfirmDialog';
import { ErrorBanner } from '../../ui/ErrorBanner';
import { formatBytes, formatCount, formatDateTime, formatDuration } from '../../ui/format';
import { Icon } from '../../ui/icons';
import { TableScroll } from '../../ui/TableScroll';
import { useAnnounce, useToast } from '../../ui/Toasts';
import { countryName, isCountry } from './words';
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

/** The country a hash query asks for (country=VN), or undefined. The server has no such filter: the console filters what it lists. */
export function countryOf(q: URLSearchParams): string | undefined {
  const c = q.get('country') ?? '';
  return isCountry(c) ? c.toUpperCase() : undefined;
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

/** What the list read holds, by direction and by output (both directions). */
export interface SessionCounts {
  play: number;
  publish: number;
  outputs: Record<Output, number>;
  /** The read listed fewer than total: the counts are of the listed ones only. */
  partial: boolean;
}

/** Counts a list read: no other endpoint, only its rows and its total. */
export function countsOf(list: Pick<SessionList, 'sessions' | 'total'>): SessionCounts {
  const outputs = Object.fromEntries(OUTPUTS.map((o) => [o, 0])) as Record<Output, number>;
  let play = 0;
  let publish = 0;
  for (const r of list.sessions) {
    if (r.direction === 'publish') publish++;
    else play++;
    if (r.output in outputs) outputs[r.output]++;
  }
  return { play, publish, outputs, partial: list.sessions.length < list.total };
}

/**
 * Small Tabler cards over the Sessions page's table: how many play and
 * publish, and how many on each output, in the list as read (and so as
 * filtered). Past the first SESSION_LIMIT a note says the counts are partial.
 */
function SessionCountCards({ list }: { list: SessionList }) {
  const c = countsOf(list);
  const id = useId();
  return (
    <section className="sess-counts" aria-labelledby={id}>
      <h2 id={id} className="visually-hidden">
        Session counts
      </h2>
      <div className="row row-cards">
        <DirectionCard label="Playing" value={c.play} icon="play" tone="primary" />
        <DirectionCard label="Publishing" value={c.publish} icon="upload" tone="green" />
        <div className="col-12 col-lg-6">
          <div className="card card-sm h-100">
            <div className="card-body">
              <div className="subheader mb-2">By output</div>
              <dl className="sess-by-output">
                {OUTPUTS.map((o) => (
                  <div key={o} className="sess-by-output-item" data-zero={c.outputs[o] === 0 || undefined}>
                    <dt>{OUTPUT_LABEL[o]}</dt>
                    <dd>{formatCount(c.outputs[o])}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </div>
        </div>
      </div>
      {c.partial && (
        <p className="text-secondary small mt-2 mb-0">
          Counted from the {formatCount(list.sessions.length)} listed, of {formatCount(list.total)} in all.
        </p>
      )}
    </section>
  );
}

function DirectionCard({
  label,
  value,
  icon,
  tone,
}: {
  label: string;
  value: number;
  icon: 'play' | 'upload';
  tone: 'primary' | 'green';
}) {
  return (
    <div className="col-6 col-lg-3">
      <div className="card card-sm h-100">
        <div className="card-body d-flex align-items-center">
          <div className="row align-items-center g-3 flex-grow-1">
            <div className="col-auto">
              <span className={`avatar avatar-md bg-${tone}-lt`}>
                <Icon name={icon} />
              </span>
            </div>
            <dl className="col sess-direction">
              <dt className="subheader">{label}</dt>
              <dd className="m-0">{formatCount(value)}</dd>
            </dl>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * The columns' heads, shared by the table and the placeholder rows. A
 * stream's own table (fixed) has no Stream column: every row is that stream.
 * The Country column is there once a listed session has one.
 */
function Head({ canKick, fixed, country = false }: { canKick: boolean; fixed: boolean; country?: boolean }) {
  return (
    <thead>
      <tr>
        {!fixed && <th scope="col">Stream</th>}
        <th scope="col" className="sess-dir">
          Direction
        </th>
        <th scope="col" className="sess-output">
          Output
        </th>
        <th scope="col">Address</th>
        {country && (
          <th scope="col" className="sess-country">
            Country
          </th>
        )}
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
        {canKick && (
          <th scope="col">
            <span className="visually-hidden">Actions</span>
          </th>
        )}
      </tr>
    </thead>
  );
}

const GHOST_ROWS = 5;
/**
 * Placeholder cells per column (its class, the placeholder's width), so the
 * five rows read as rows of a table, not a block. The Stream column's cell
 * is left out of a stream's own table, as its head is.
 */
const GHOST_STREAM = { td: '', w: 'col-8' } as const;
const GHOST = [
  { td: 'sess-dir', w: 'col-6' },
  { td: 'sess-output', w: 'col-7' },
  { td: '', w: 'col-9' },
  { td: 'sess-token', w: 'col-5' },
  { td: 'sess-started', w: 'col-6' },
  { td: 'sess-length', w: 'col-5' },
  { td: 'sess-bytes', w: 'col-6' },
] as const;

/** While the first read runs: five placeholder rows (Tabler's .placeholder), hidden from screen readers. */
function GhostTable({ canKick, fixed }: { canKick: boolean; fixed: boolean }) {
  const cells = fixed ? GHOST : [GHOST_STREAM, ...GHOST];
  return (
    <div className="table-responsive table-wrap" aria-busy="true">
      <p className="visually-hidden">Reading the sessions…</p>
      <table className="table table-vcenter card-table table-sm sess-table" aria-hidden="true">
        <Head canKick={canKick} fixed={fixed} />
        <tbody className="placeholder-glow">
          {Array.from({ length: GHOST_ROWS }, (_, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: fixed placeholder rows that never reorder.
            <tr key={i} className="sess-ghost">
              {cells.map((c, j) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: fixed placeholder cells.
                <td key={j} className={c.td}>
                  <span className={`placeholder ${c.w}`} />
                </td>
              ))}
              {canKick && <td className="sess-actions" />}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function sameRecord(a: SessionRecord, b: SessionRecord): boolean {
  return (
    a === b ||
    (a.id === b.id &&
      a.bytes === b.bytes &&
      a.last_seen_at === b.last_seen_at &&
      a.authorized === b.authorized &&
      a.token_id === b.token_id &&
      a.token_kind === b.token_kind &&
      a.token_expires_at === b.token_expires_at &&
      a.remote === b.remote &&
      a.country === b.country)
  );
}

/** A token's kind in words (contract C). */
const TOKEN_KIND: Record<TokenKind, string> = { server: 'Server token', policy: 'Policy token' };

/**
 * The token column: the token's ID (its tag, never the token), its kind (a
 * v2.0.1 server; a policy's token has no ID) and its expiry, "Verified"
 * for a token with neither ID nor kind, or "None".
 */
function TokenCell({ r }: { r: SessionRecord }) {
  if (!r.authorized) return <span className="sess-muted">None</span>;
  const kind = r.token_kind === undefined ? undefined : TOKEN_KIND[r.token_kind];
  return (
    <>
      {r.token_id !== undefined ? <span className="mono">{r.token_id}</span> : (kind ?? 'Verified')}
      {r.token_id !== undefined && kind !== undefined && <span className="sess-sub">{kind}</span>}
      {r.token_expires_at !== undefined && (
        <span className="sess-sub">Expires {formatDateTime(r.token_expires_at)}</span>
      )}
    </>
  );
}

interface RowProps {
  r: SessionRecord;
  canKick: boolean;
  /** A stream's own table: no Stream cell; the Output cell says the rest. */
  fixed: boolean;
  /** The table has the Country column. */
  country: boolean;
  onKick(r: SessionRecord): void;
}

const dvrBadge = (r: SessionRecord) => r.timeshift === true && <span className="badge">DVR</span>;

/**
 * One session. A refresh every 5 s hands new objects; an unchanged session
 * skips rendering. In a stream's own table the name it is served under (a
 * rendition, when not the stream's own) and the DVR badge move into the
 * Output cell, so leaving out the Stream column loses nothing.
 */
const Row = memo(
  function Row({ r, canKick, fixed, country, onKick }: RowProps) {
    return (
      <tr data-id={r.id}>
        {!fixed && (
          <td className="sess-stream">
            <Link href={`/streams/${encodeURIComponent(r.stream)}`} className="mono">
              {r.served}
            </Link>
            {dvrBadge(r)}
          </td>
        )}
        <td className="sess-dir">{r.direction === 'publish' ? 'Publish' : 'Play'}</td>
        <td className="sess-output">
          {outputText(r)}
          {fixed && dvrBadge(r)}
          {fixed && r.served !== r.stream && (
            <span className="sess-sub">
              as <span className="mono">{r.served}</span>
            </span>
          )}
        </td>
        <td className="sess-remote mono">{r.remote}</td>
        {country && (
          <td className="sess-country">
            {r.country === undefined ? <span className="sess-muted">Unknown</span> : countryName(r.country)}
          </td>
        )}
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
  (a, b) =>
    a.canKick === b.canKick &&
    a.fixed === b.fixed &&
    a.country === b.country &&
    a.onKick === b.onKick &&
    sameRecord(a.r, b.r),
);

/**
 * The Sessions list (R-CN13): live play and publish sessions, read again
 * on the live feed's session events (every 5 s while it is down) while the
 * tab is visible, filtered by stream, output and direction from the hash
 * query, so a link (#/sessions?stream=cam1) opens it filtered. One read
 * lists at most 1000; the count says how many match in all, and count
 * cards above the table say how many play, publish and use each output.
 * Editors can kick a session after a confirm that says what the server's
 * 60 s hold does. A record never holds a token: the token column shows
 * its ID, the tag it was minted with.
 *
 * On a server that knows where viewers are (v2.0.1 with sessions.geoip_db)
 * a Country column and filter show. The filter is the console's own, over
 * the sessions listed, and says so when the server has more than it lists.
 *
 * With stream (the stream page's card), the stream is fixed and its field
 * hidden, the output and direction filters live in this component (the
 * page's URL is not written), there are no count cards, and the table is
 * named "Sessions of {stream}". heading titles the card there.
 */
export function SessionTable({
  stream,
  heading,
}: {
  stream?: string;
  heading?: { title: string; note?: ReactNode };
} = {}) {
  const can = useCan();
  const announce = useAnnounce();
  const [params, setParams] = useSearchParams();
  const [local, setLocal] = useState<{ output?: Output; direction?: Direction; country?: string }>({});
  const filter = useMemo<SessionsFilter>(
    () =>
      stream === undefined
        ? filterOf(params)
        : { limit: SESSION_LIMIT, stream, output: local.output, direction: local.direction },
    [stream, params, local],
  );
  const country = stream === undefined ? countryOf(params) : local.country;
  const q = useSessions(filter, { live: true });
  const streamId = useId();
  const titleId = useId();
  const [draft, setDraft] = useState(filter.stream ?? '');
  const [draftError, setDraftError] = useState<string | undefined>();
  const [kicking, setKicking] = useState<SessionRecord | null>(null);

  // A link to another stream's sessions, followed while on the page, fills the field anew.
  useEffect(() => {
    setDraft(filter.stream ?? '');
    setDraftError(undefined);
  }, [filter.stream]);

  const set = (k: 'stream' | 'output' | 'direction' | 'country', v: string) => {
    if (stream !== undefined) {
      // The stream page: its own state, never the page's URL.
      if (k === 'output') setLocal((l) => ({ ...l, output: v === '' ? undefined : (v as Output) }));
      if (k === 'direction') setLocal((l) => ({ ...l, direction: v === '' ? undefined : (v as Direction) }));
      if (k === 'country') setLocal((l) => ({ ...l, country: v === '' ? undefined : v }));
      return;
    }
    setParams(
      (p) => {
        const n = new URLSearchParams(p);
        if (v === '') n.delete(k);
        else n.set(k, v);
        return n;
      },
      { replace: true },
    );
  };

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
  const rows = useMemo(
    () => (country === undefined ? data?.sessions : data?.sessions.filter((r) => r.country === country)),
    [data, country],
  );
  const countries = useMemo(() => {
    const all = new Set((data?.sessions ?? []).flatMap((r) => (r.country === undefined ? [] : [r.country])));
    if (country !== undefined) all.add(country);
    return [...all].map((c) => ({ c, name: countryName(c) })).sort((a, b) => a.name.localeCompare(b.name));
  }, [data, country]);
  const hasCountry = countries.length > 0;
  const count = data === undefined || rows === undefined ? '' : countText(rows.length, data.total);
  const filterKey = [filter.stream, filter.output, filter.direction, country].map((v) => v ?? '').join('\n');
  // The count is said once the list of a new filter arrives: not on mount, not on a refresh.
  const saidFor = useRef(filterKey);
  useEffect(() => {
    if (data === undefined || saidFor.current === filterKey) return;
    saidFor.current = filterKey;
    announce(count);
  }, [data, filterKey, count, announce]);

  const onKick = useCallback((r: SessionRecord) => setKicking(r), []);
  const filtered =
    (stream === undefined && filter.stream !== undefined) ||
    filter.output !== undefined ||
    filter.direction !== undefined ||
    country !== undefined;
  const clear = () => {
    if (stream !== undefined) {
      setLocal({});
      return;
    }
    setDraft('');
    setDraftError(undefined);
    setParams(new URLSearchParams(), { replace: true });
  };
  const fixed = stream !== undefined;
  const cols = (can.write ? 9 : 8) - (fixed ? 1 : 0) + (hasCountry ? 1 : 0);

  return (
    <>
      {stream === undefined && data !== undefined && rows !== undefined && (
        <SessionCountCards list={country === undefined ? data : { sessions: rows, total: rows.length }} />
      )}
      <section
        className="card sessions"
        aria-labelledby={heading === undefined ? undefined : titleId}
        data-stream={stream === undefined ? undefined : true}
      >
        <div className="card-header toolbar sess-toolbar">
          {heading !== undefined && (
            <div className="sess-heading">
              <h2 id={titleId} className="card-title">
                {heading.title}
              </h2>
              {heading.note !== undefined && <p className="text-secondary m-0">{heading.note}</p>}
            </div>
          )}
          {stream === undefined && (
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
          )}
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
          {hasCountry && (
            <label className="toolbar-field">
              <span>Country</span>
              <select className="input" value={country ?? ''} onChange={(e) => set('country', e.target.value)}>
                <option value="">All countries</option>
                {countries.map(({ c, name }) => (
                  <option key={c} value={c}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <p className="toolbar-count toolbar-end">{count}</p>
          {country !== undefined && data !== undefined && data.sessions.length < data.total && (
            <p className="text-secondary sess-note">
              Only the {formatCount(data.sessions.length)} sessions listed are searched for a country, of{' '}
              {formatCount(data.total)} in all.
            </p>
          )}
        </div>

        {q.error !== null && (
          <div className="card-body border-bottom">
            <ErrorBanner error={q.error} onRetry={() => void q.refetch()} />
          </div>
        )}

        {rows === undefined ? (
          q.error === null && <GhostTable canKick={can.write} fixed={fixed} />
        ) : (
          <TableScroll label={stream === undefined ? 'Sessions' : `Sessions of ${stream}`}>
            <table className="table table-vcenter card-table table-sm sess-table">
              <caption className="visually-hidden">
                {stream === undefined ? 'Sessions' : `Sessions of ${stream}`}
              </caption>
              <Head canKick={can.write} fixed={fixed} country={hasCountry} />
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
                  rows.map((r) => (
                    <Row key={r.id} r={r} canKick={can.write} fixed={fixed} country={hasCountry} onKick={onKick} />
                  ))
                )}
              </tbody>
            </table>
          </TableScroll>
        )}

        {kicking !== null && <KickDialog r={kicking} onDone={() => setKicking(null)} />}
      </section>
    </>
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
    // (the dashboard's count) when next used.
    void invalidate(['sessions'], client);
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
        {r.country !== undefined && (
          <>
            <dt>Country</dt>
            <dd>{countryName(r.country)}</dd>
          </>
        )}
      </dl>
      {error !== null && <ErrorBanner error={error} />}
    </ConfirmDialog>
  );
}
