import { memo, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link } from 'wouter';
import type { SwitchReason } from '../../api/contract';
import { familyOf, OPT_IN_FAMILIES } from '../../api/events';
import type { FeedEvent } from '../../api/feedHub';
import { useSession } from '../../api/queries';
import { allowed } from '../../app/routes';
import { redactText, redactUrl } from '../../lib/redact';
import { Button } from '../../ui/Button';
import { formatBytes, formatCount, formatDateTime, formatDuration } from '../../ui/format';
import { TableScroll } from '../../ui/TableScroll';
import { useAnnounce } from '../../ui/Toasts';
import { reasonWords } from '../policies/rules';
import { countryName, endReasonWords } from '../sessions/words';
import './events.css';

/**
 * The event families the server declares (internal/events/types.go), in
 * the order the checkboxes show them, with a plain name. session is the
 * opt-in family: unchecked until chosen.
 */
export const FAMILIES: readonly { id: string; label: string }[] = [
  { id: 'stream', label: 'Streams' },
  { id: 'input', label: 'Inputs' },
  { id: 'transcoder', label: 'Transcoders' },
  { id: 'push', label: 'Pushes' },
  { id: 'recording', label: 'Recordings' },
  { id: 'webhook', label: 'Webhooks' },
  { id: 'config', label: 'Config' },
  { id: 'tls', label: 'Certificate' },
  { id: 'server', label: 'Server' },
  { id: 'session', label: 'Sessions' },
];

/** How long new events gather before the polite region says how many came. */
export const ANNOUNCE_MS = 5_000;

const DEFAULT_FAMILIES = FAMILIES.filter((f) => !OPT_IN_FAMILIES.includes(f.id)).map((f) => f.id);

/** The families a filter shows: '*' is every family but the opt-in ones. */
export function familiesOf(filter: readonly string[]): Set<string> {
  const out = new Set<string>();
  for (const p of filter) {
    if (p === '*') for (const f of DEFAULT_FAMILIES) out.add(f);
    else if (p.endsWith('.*')) out.add(p.slice(0, -2));
  }
  return out;
}

/**
 * The filter for a set of families: '*' while every default family is
 * on (so a family a newer server adds still shows), else one family.*
 * each; session.* when chosen.
 */
export function filterOf(families: ReadonlySet<string>): string[] {
  const all = DEFAULT_FAMILIES.every((f) => families.has(f));
  const out = all ? ['*'] : DEFAULT_FAMILIES.filter((f) => families.has(f)).map((f) => `${f}.*`);
  for (const f of OPT_IN_FAMILIES) if (families.has(f)) out.push(`${f}.*`);
  return out;
}

type Data = Record<string, unknown>;
const str = (d: Data, k: string): string => (typeof d[k] === 'string' ? (d[k] as string) : '');
const num = (d: Data, k: string): number | undefined => (typeof d[k] === 'number' ? (d[k] as number) : undefined);

/** E: the words of each input.switched reason, after "Switched from input a to input b". */
export const SWITCH_REASON_TEXT: Record<SwitchReason, string> = {
  manual: 'by hand',
  failover: 'after a failure',
  failback: 'back to a preferred input',
  edit: 'after an edit',
};

/** " by hand" for a known reason; nothing for none (an older server) or one this console does not know. */
function reasonText(reason: string): string {
  return Object.hasOwn(SWITCH_REASON_TEXT, reason) ? ` ${SWITCH_REASON_TEXT[reason as SwitchReason]}` : '';
}
const err = (d: Data) => {
  const e = str(d, 'error');
  return e === '' ? '' : `: ${redactText(e)}`;
};
const url = (d: Data) => redactUrl(str(d, 'url'));
/** A client's address, with its country when the server knows it. */
const from = (d: Data) => {
  const country = str(d, 'country');
  return `${redactText(str(d, 'remote'))}${country === '' ? '' : ` (${countryName(country)})`}`;
};

/**
 * One line that says what happened, from the event's data (R-W5). Every
 * text the server sent is redacted again: URLs and errors already come
 * redacted, and the console never shows a secret (R-CN9).
 */
export function summaryOf(e: FeedEvent): string {
  const d: Data = typeof e.data === 'object' && e.data !== null ? (e.data as Data) : {};
  switch (e.type) {
    case 'server.started': {
      const v = str(d, 'version');
      return v === '' ? 'Server started' : `Server ${v} started`;
    }
    case 'server.stopping':
      return 'Server stopping';
    case 'config.applied': {
      const restart = Array.isArray(d.restart_required) ? (d.restart_required as unknown[]).map(String) : [];
      const from = str(d, 'source') === 'file' ? 'from the file' : 'through the API';
      return restart.length === 0
        ? `Config applied ${from}`
        : `Config applied ${from}; a restart is needed for ${restart.join(', ')}`;
    }
    case 'config.reload_failed':
      return `Config reload failed${err(d)}`;
    case 'tls.reloaded':
      return `Certificate loaded; it expires ${formatDateTime(str(d, 'not_after'))}`;
    case 'tls.reload_failed':
      return `Certificate reload failed${err(d)}`;
    case 'stream.created':
      if (d.runtime === true) return `Runtime stream started from template ${str(d, 'template')}`;
      return d.disabled === true ? 'Created, disabled' : 'Created';
    case 'stream.updated':
      return `Edited: applied as ${str(d, 'applied')}`;
    case 'stream.deleted':
      return d.runtime === true ? `Runtime stream ended: ${str(d, 'reason')}` : 'Deleted';
    case 'stream.started':
      return 'Started';
    case 'stream.stopped':
      return 'Stopped';
    case 'stream.failed': {
      const retry = num(d, 'retry_in_ms');
      return `Failed${err(d)}${retry === undefined ? '' : `; restarts in ${formatDuration(retry / 1000)}`}`;
    }
    case 'stream.restarted': {
      const reason = str(d, 'reason');
      return reason === 'operator' ? 'Restarted by hand' : `Restarted${reason === '' ? '' : `: ${redactText(reason)}`}`;
    }
    case 'input.active':
      return `Input ${num(d, 'input') ?? '?'} active: ${url(d)}`;
    case 'input.switched': {
      const from = num(d, 'from');
      const to = num(d, 'to') ?? '?';
      return from === undefined || from < 0
        ? `Switched to input ${to} (the active input was removed): ${url(d)}`
        : `Switched from input ${from} to input ${to}${reasonText(str(d, 'reason'))}: ${url(d)}`;
    }
    case 'input.failed':
      return `Input ${num(d, 'input') ?? '?'} failed${err(d)}`;
    case 'transcoder.started': {
      const spawns = num(d, 'spawns') ?? 1;
      return `${cap(str(d, 'child') || 'transcoder')} started${spawns > 1 ? ` again (start ${spawns})` : ''}`;
    }
    case 'transcoder.exited':
      return `${cap(str(d, 'child') || 'transcoder')} exited${err(d)}`;
    case 'push.connected':
      return `Push ${str(d, 'push')} connected to ${redactUrl(str(d, 'target'))}`;
    case 'push.failed':
      return `Push ${str(d, 'push')} to ${redactUrl(str(d, 'target'))} failed${err(d)}`;
    case 'webhook.test':
      return `Test sent to ${str(d, 'target')}`;
    case 'recording.started':
      return 'Recording started';
    case 'recording.stopped':
      return `Recording stopped: ${str(d, 'reason')}`;
    case 'recording.dropped':
      return `Recording dropped a segment: ${str(d, 'reason')}`;
    case 'session.started':
      return `${cap(str(d, 'direction') || 'play')} ${str(d, 'output')} from ${from(d)}`;
    case 'session.ended': {
      const bytes = num(d, 'bytes');
      const ms = num(d, 'duration_ms');
      const parts = [endReasonWords(str(d, 'reason'))];
      if (ms !== undefined) parts.push(formatDuration(ms / 1000));
      if (bytes !== undefined) parts.push(formatBytes(bytes));
      return `${cap(str(d, 'direction') || 'play')} ${str(d, 'output')} from ${from(d)} ended: ${parts.filter((p) => p !== '').join(', ')}`;
    }
    case 'session.refused': {
      const text = (k: string) => redactText(str(d, k));
      const policy = text('policy');
      return `Refused ${text('output')} play of ${text('served')} from ${from(d)}: ${reasonWords(str(d, 'reason'))}${policy === '' ? '' : ` (policy ${policy})`}${d.timeshift === true ? ' (DVR)' : ''}`;
    }
    default:
      return '';
  }
}

const cap = (s: string) => (s === '' ? s : s[0]?.toUpperCase() + s.slice(1));

const Row = memo(function Row({ e, linkStreams }: { e: FeedEvent; linkStreams: boolean }) {
  return (
    <tr data-id={e.id} data-family={familyOf(e.type)}>
      <td className="ev-time">
        <time dateTime={e.time}>{formatDateTime(e.time)}</time>
      </td>
      <td className="ev-type mono">{e.type}</td>
      <td className="ev-stream">
        {e.stream === undefined ? (
          ''
        ) : linkStreams ? (
          <Link href={`/streams/${encodeURIComponent(e.stream)}`} className="mono">
            {e.stream}
          </Link>
        ) : (
          <span className="mono">{e.stream}</span>
        )}
      </td>
      <td className="ev-summary">
        <span className="ev-summary-text">{summaryOf(e)}</span>
      </td>
    </tr>
  );
});

const events = (n: number) => `${formatCount(n)} ${n === 1 ? 'event' : 'events'}`;

/**
 * The live events (R-CN16): time, type, stream and a summary, newest
 * first. The table is not a live region: a count in the polite region
 * says how many new events came, at most every ANNOUNCE_MS. Pause holds
 * the rows as they are (the feed and every page's refresh go on) and
 * counts what came since; Resume shows them. The family checkboxes are
 * this tab's filter, with session events only when chosen.
 */
export function EventTable({
  events: list,
  total,
  filter,
  onFilter,
}: {
  events: FeedEvent[];
  total: number;
  filter: readonly string[];
  onFilter(f: string[]): void;
}) {
  const announce = useAnnounce();
  const role = useSession()?.role;
  const [paused, setPaused] = useState<{ events: FeedEvent[]; total: number } | null>(null);
  const shown = paused?.events ?? list;
  const families = useMemo(() => familiesOf(filter), [filter]);
  const legendId = useId();

  // The polite count: new events gather for ANNOUNCE_MS, then one line says how many.
  const said = useRef(total);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const latest = useRef(total);
  latest.current = total;
  useEffect(() => {
    if (paused !== null || total <= said.current || timer.current !== undefined) return;
    timer.current = setTimeout(() => {
      timer.current = undefined;
      const n = latest.current - said.current;
      said.current = latest.current;
      if (n > 0) announce(`${events(n)} new`);
    }, ANNOUNCE_MS);
  }, [total, paused, announce]);
  useEffect(
    () => () => {
      if (timer.current !== undefined) clearTimeout(timer.current);
    },
    [],
  );

  const toggle = (id: string, on: boolean) => {
    const next = new Set(families);
    if (on) next.add(id);
    else next.delete(id);
    onFilter(filterOf(next));
  };

  const pause = () => {
    if (timer.current !== undefined) clearTimeout(timer.current);
    timer.current = undefined;
    setPaused({ events: list, total });
  };
  const resume = () => {
    // What came while paused is shown now, not announced.
    said.current = total;
    setPaused(null);
  };

  const since = paused === null ? 0 : total - paused.total;
  const linkStreams = role !== undefined && allowed('/streams/x', role);

  return (
    <div className="card events">
      <div className="card-header ev-header">
        <fieldset className="ev-families" aria-labelledby={legendId}>
          <legend id={legendId} className="ev-legend">
            Show
          </legend>
          <div className="form-selectgroup form-selectgroup-pills">
            {FAMILIES.map((f) => {
              const optIn = OPT_IN_FAMILIES.includes(f.id);
              return (
                <label key={f.id} className="form-selectgroup-item ev-family">
                  <input
                    type="checkbox"
                    className="form-selectgroup-input"
                    checked={families.has(f.id)}
                    aria-describedby={optIn ? `${legendId}-${f.id}` : undefined}
                    onChange={(e) => toggle(f.id, e.target.checked)}
                  />
                  <span className="form-selectgroup-label">
                    <span className="form-selectgroup-check" />
                    {f.label}
                    {optIn && (
                      // Hidden from the name, read as the box's description.
                      <span id={`${legendId}-${f.id}`} className="ev-hint" aria-hidden="true">
                        every play and publish
                      </span>
                    )}
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>

        <div className="ev-bar">
          {paused === null ? (
            <Button size="sm" icon="pause" onClick={pause}>
              Pause
            </Button>
          ) : (
            <Button size="sm" variant="primary" icon="play" onClick={resume}>
              Resume
            </Button>
          )}
          <p className="toolbar-count">
            {paused === null
              ? `${events(shown.length)} shown`
              : `Paused with ${events(shown.length)} shown; ${formatCount(since)} new since.`}
          </p>
        </div>
      </div>

      <TableScroll label="Events, newest first">
        <table className="table table-vcenter card-table table-sm ev-table">
          <caption className="visually-hidden">Events, newest first</caption>
          <thead>
            <tr>
              <th scope="col" className="ev-time">
                Time
              </th>
              <th scope="col" className="ev-type">
                Type
              </th>
              <th scope="col" className="ev-stream">
                Stream
              </th>
              <th scope="col">Summary</th>
            </tr>
          </thead>
          <tbody>
            {shown.length === 0 ? (
              <tr>
                <td colSpan={4} className="table-empty">
                  {families.size === 0
                    ? 'No family is chosen: tick one above.'
                    : 'No event yet. New ones appear at the top.'}
                </td>
              </tr>
            ) : (
              shown.map((e) => <Row key={e.id} e={e} linkStreams={linkStreams} />)
            )}
          </tbody>
        </table>
      </TableScroll>
    </div>
  );
}
