import { type JSX, type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import type { Status, Stream } from '../../api/queries';
import { Card } from '../../ui/Card';
import { formatCount, formatDateTime, formatSince } from '../../ui/format';
import { Icon } from '../../ui/icons';
import { Sparkline, type SparkTone } from '../../ui/Sparkline';
import { type LampState, StatusLamp } from '../../ui/StatusLamp';
import { pushPoint } from '../dashboard/series';
import type { OutputName } from '../play/urls';
import { codecText } from './config/values';
import { InputDots } from './InputDots';
import { InputSwitchMenu } from './InputSwitchMenu';
import { LastError } from './LastError';
import { MediaSummary } from './MediaSummary';
import { PushTargets } from './PushTargets';
import { OUTPUT_LABEL, viewersOf } from './rows';
import { canSwitch, formatKbps, hasStats, ingestKbps } from './stats';
import { Thumbnail } from './Thumbnail';

const STALE = 'The last status read failed: the line stops at the last good read.';

/** A labelled line of the card. */
function Item({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="datagrid-item">
      <div className="datagrid-title">{title}</div>
      <div className="datagrid-content">{children}</div>
    </div>
  );
}

/** A sparkline with the stale badge when the last status read failed. */
function Spark({ points, label, tone, stale }: { points: number[]; label: string; tone: SparkTone; stale: boolean }) {
  return (
    <div className="now-spark">
      <Sparkline points={points} label={label} tone={tone} />
      {stale && (
        <span className="badge now-stale" title={STALE}>
          <Icon name="warn" />
          stale
        </span>
      )}
    </div>
  );
}

const NO_MEDIA = 'No media from the active input';

/**
 * The Ingest figure: the active input's rate; Measuring… while a running or
 * starting stream is in its generation's first MEASURE_MS (rates are 0
 * before two samples); after that an amber dash for a running stream whose
 * active input delivers nothing (its words for a screen reader too); and
 * for a stream not running, no input in use or no media, in grey.
 */
function IngestFigure({ status, measuring }: { status: Status; measuring: boolean }) {
  const kbps = ingestKbps(status);
  if (kbps !== null && kbps > 0) return <div className="now-figure">{formatKbps(kbps)}</div>;
  const live = status.state === 'running' || status.state === 'starting';
  if (live && measuring) return <div className="text-secondary now-ingest-note">Measuring…</div>;
  if (status.state === 'running')
    return (
      <div className="now-figure now-ingest--none">
        <span title={NO_MEDIA} aria-hidden="true">
          —
        </span>
        <span className="visually-hidden">{NO_MEDIA}</span>
      </div>
    );
  return (
    <div className="text-secondary now-ingest-note">{status.active_input < 0 ? 'No input in use' : 'No media'}</div>
  );
}

/**
 * What the stream is doing now, beside its player: the lamp and since
 * when, its viewers with a sparkline of the last reads, the inputs as
 * dots (a failed one ringed in red), the tracks as chips, its generation
 * (the rebuilds and restarts), the last error with the part it came from
 * and, when the stream makes one, its latest thumbnail.
 *
 * status is the page's live read and statusAt its dataUpdatedAt: a point
 * is added once per new read, at most SERIES_MAX, in this component's
 * state only. statusFailed (the last read failed) adds no point and marks
 * the line stale. Every URL and error the server sends is redacted again.
 *
 * An editor gets the Switch input menu beside the dots (InputSwitchMenu,
 * with the resolved inputs' timeout_sec for the switch's deadline).
 *
 * On a v2.0.1 server the push targets follow, with a switch each for an
 * editor (PushTargets).
 *
 * A v2.0.1 status (hasStats) adds the Ingest line, the active input's rate
 * with its own sparkline, and puts v1's media summary in the tracks'
 * place; a v2.0.0 status shows neither (the older-server rule).
 */
export function NowCard({
  name,
  status,
  statusAt,
  statusFailed,
  failed,
  measuring = false,
  resolved,
  raw,
  etag,
}: {
  name: string;
  status: Status | undefined;
  statusAt: number;
  statusFailed: boolean;
  /** The inputs seen failing (health.ts). */
  failed: readonly number[];
  /** Its generation is still measuring at this read (stats.ts), so a rate of 0 is not a fact yet. */
  measuring?: boolean;
  resolved: Stream;
  /** The stored record and its ETag, which a push target's switch writes; none for a runtime stream. */
  raw?: Stream | undefined;
  etag?: string | undefined;
}): JSX.Element {
  const interval = resolved.thumbnail?.interval_sec ?? 0;
  const timeouts = useMemo(() => (resolved.inputs ?? []).map((i) => i.timeout_sec), [resolved.inputs]);
  const state: LampState = resolved.disabled === true ? 'disabled' : (status?.state ?? 'stopped');
  const [points, setPoints] = useState<number[]>([]);
  const [ingest, setIngest] = useState<number[]>([]);
  const lastAt = useRef(0);

  useEffect(() => {
    if (status === undefined || statusFailed || statusAt === 0 || statusAt === lastAt.current) return;
    lastAt.current = statusAt;
    const v = viewersOf(status);
    setPoints((p) => pushPoint(p, v));
    if (hasStats(status)) {
      const bps = (ingestKbps(status) ?? 0) * 1000;
      setIngest((p) => pushPoint(p, bps));
    }
  }, [status, statusAt, statusFailed]);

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
  const stats = hasStats(status);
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

      <div className="now-bands">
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
            <Spark points={points} label={`Viewers, last ${points.length} reads`} tone="azure" stale={statusFailed} />
          )}
        </div>

        {stats && (
          <div className="now-viewers now-ingest">
            <Item title="Ingest">
              <IngestFigure status={status} measuring={measuring} />
            </Item>
            {ingest.length >= 2 && (
              <Spark
                points={ingest}
                label={`Ingest bitrate, last ${ingest.length} reads`}
                tone="green"
                stale={statusFailed}
              />
            )}
          </div>
        )}
      </div>

      <div className="datagrid now-grid">
        <Item title="Inputs">
          <div className="now-inputs">
            <InputDots status={status} failed={failed} />
            <InputSwitchMenu name={name} read={{ status, at: statusAt }} timeouts={timeouts} failed={failed} />
          </div>
        </Item>
        {stats ? (
          <div className="media-wrap">
            <MediaSummary status={status} measuring={measuring} />
          </div>
        ) : (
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
        )}
        {canSwitch(status) && (resolved.outputs?.push ?? []).length > 0 && (
          <Item title="Push destinations">
            <PushTargets name={name} raw={raw} etag={etag} resolved={resolved} status={status} />
          </Item>
        )}
        <Item title="Generation">
          {`${formatCount(status.generation)} · ${formatCount(status.rebuilds)} rebuilt for edits · ${formatCount(status.restarts)} restarted after failures`}
        </Item>
        <Item title="Last error">
          <LastError status={status} />
        </Item>
      </div>
    </Card>
  );
}
