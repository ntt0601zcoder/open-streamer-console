import { type JSX, type ReactNode, useEffect, useRef, useState } from 'react';
import type { Status, Stream } from '../../api/queries';
import { redactText, redactUrl } from '../../lib/redact';
import { Card } from '../../ui/Card';
import { formatAgo, formatCount, formatDateTime, formatSince } from '../../ui/format';
import { Icon } from '../../ui/icons';
import { Sparkline } from '../../ui/Sparkline';
import { type LampState, StatusLamp } from '../../ui/StatusLamp';
import { pushPoint } from '../dashboard/series';
import type { OutputName } from '../play/urls';
import { codecText } from './config/values';
import { OUTPUT_LABEL, viewersOf } from './rows';
import { Thumbnail } from './Thumbnail';

const STALE = 'The last status read failed: the line stops at the last good read.';

/** One dot per input, the one in use filled; the words beside them carry the meaning. */
function InputDots({ status }: { status: Status }) {
  const n = status.inputs.length;
  const active = status.active_input;
  const words = active >= 0 && active < n ? `Input ${active + 1} of ${n}` : 'No input in use';
  return (
    <div className="now-inputs">
      <span className="input-dots" role="img" aria-label={words === 'No input in use' ? words : `${words} in use`}>
        {status.inputs.map((url, i) => (
          <span
            // Inputs are positional: the index is the input's identity.
            // biome-ignore lint/suspicious/noArrayIndexKey: see above.
            key={i}
            className="input-dot"
            data-active={i === active ? 'true' : 'false'}
            title={`Input ${i + 1}: ${redactUrl(url)}`}
          />
        ))}
      </span>
      <span>{words}</span>
      <span className="text-secondary">{`${formatCount(status.input_switches)} ${status.input_switches === 1 ? 'switch' : 'switches'}`}</span>
    </div>
  );
}

/** A labelled line of the card. */
function Item({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="datagrid-item">
      <div className="datagrid-title">{title}</div>
      <div className="datagrid-content">{children}</div>
    </div>
  );
}

/**
 * What the stream is doing now, beside its player: the lamp and since
 * when, its viewers with a sparkline of the last reads, the inputs as
 * dots, the tracks as chips, its generation, the last error and, when the
 * stream makes one, its latest thumbnail.
 *
 * status is the page's live read and statusAt its dataUpdatedAt: a point
 * is added once per new read, at most SERIES_MAX, in this component's
 * state only. statusFailed (the last read failed) adds no point and marks
 * the line stale. Every URL and error the server sends is redacted again.
 */
export function NowCard({
  name,
  status,
  statusAt,
  statusFailed,
  resolved,
}: {
  name: string;
  status: Status | undefined;
  statusAt: number;
  statusFailed: boolean;
  resolved: Stream;
}): JSX.Element {
  const interval = resolved.thumbnail?.interval_sec ?? 0;
  const state: LampState = resolved.disabled === true ? 'disabled' : (status?.state ?? 'stopped');
  const [points, setPoints] = useState<number[]>([]);
  const lastAt = useRef(0);

  useEffect(() => {
    if (status === undefined || statusAt === 0 || statusAt === lastAt.current) return;
    lastAt.current = statusAt;
    const v = viewersOf(status);
    setPoints((p) => pushPoint(p, v));
  }, [status, statusAt]);

  if (status === undefined)
    return (
      <Card title="Now" className="now-card">
        {interval > 0 && <Thumbnail name={name} intervalSec={interval} />}
        <p className="page-note" aria-busy="true">
          Reading its status…
        </p>
      </Card>
    );

  const outputs = Object.entries(status.sessions);
  const lastError = status.last_error ?? '';
  return (
    <Card title="Now" className="now-card">
      {interval > 0 && <Thumbnail name={name} intervalSec={interval} />}
      <div className="now-state">
        <StatusLamp state={state} />
        {status.since === null ? (
          <span className="text-secondary">between runs</span>
        ) : (
          <span className="text-secondary">
            for{' '}
            <time dateTime={status.since} title={formatDateTime(status.since)}>
              {formatSince(status.since)}
            </time>
          </span>
        )}
      </div>

      <div className="now-viewers">
        <div>
          <div className="datagrid-title">Viewers</div>
          <div className="now-figure">{formatCount(viewersOf(status))}</div>
          {outputs.length > 0 && (
            <div className="text-secondary now-sub">
              {outputs.map(([k, v]) => `${OUTPUT_LABEL[k as OutputName] ?? k} ${formatCount(v)}`).join(', ')}
            </div>
          )}
        </div>
        {points.length >= 2 && (
          <div className="now-spark">
            <Sparkline points={points} label={`Viewers, last ${points.length} reads`} tone="azure" />
            {statusFailed && (
              <span className="badge now-stale" title={STALE}>
                <Icon name="warn" />
                stale
              </span>
            )}
          </div>
        )}
      </div>

      <div className="datagrid now-grid">
        <Item title="Inputs">
          <InputDots status={status} />
        </Item>
        <Item title="Tracks">
          {status.tracks.length === 0 ? (
            <span className="text-secondary">No tracks yet</span>
          ) : (
            <span className="now-chips">
              {status.tracks.map((t) => (
                <span key={t.track} className="badge os-chip">
                  <Icon name={t.kind === 'video' ? 'video' : 'volume'} />
                  {`${t.kind === 'video' ? 'Video' : t.kind === 'audio' ? 'Audio' : t.kind} ${codecText(t.codec)}`}
                </span>
              ))}
            </span>
          )}
        </Item>
        <Item title="Generation">
          {`${formatCount(status.generation)} · ${formatCount(status.rebuilds)} rebuilt for edits · ${formatCount(status.restarts)} restarted after failures`}
        </Item>
        {lastError !== '' && (
          <Item title="Last error">
            <span className="now-error">{redactText(lastError)}</span>
            {status.last_error_at !== undefined && (
              <time
                className="text-secondary now-sub"
                dateTime={status.last_error_at}
                title={formatDateTime(status.last_error_at)}
              >
                {formatAgo(status.last_error_at)}
              </time>
            )}
          </Item>
        )}
      </div>
    </Card>
  );
}
