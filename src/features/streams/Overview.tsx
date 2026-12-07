import type { Status, Stream } from '../../api/queries';
import { redactText, redactUrl } from '../../lib/redact';
import { formatCount, formatDateTime, formatSince } from '../../ui/format';
import { PlayPanel } from '../play/PlayPanel';
import { viewersOf } from './rows';
import { Thumbnail } from './Thumbnail';

const OUTPUT_LABEL: Record<string, string> = {
  hls: 'HLS',
  dash: 'DASH',
  httpts: 'HTTP-TS',
  rtmp: 'RTMP',
  rtsp: 'RTSP',
  srt: 'SRT',
};

/**
 * What the stream is doing now (R-CN13): its status, read again on the
 * live feed's events (every 5 s while it is down) while the tab is visible, the latest thumbnail when it makes one, and
 * the players. Every URL and error the server sends is redacted again
 * before it is shown.
 */
export function Overview({ name, status, resolved }: { name: string; status: Status | undefined; resolved: Stream }) {
  const interval = resolved.thumbnail?.interval_sec ?? 0;
  const active = status !== undefined && status.active_input >= 0 ? status.inputs[status.active_input] : undefined;
  const outputs = status === undefined ? [] : Object.entries(status.sessions);
  return (
    <div className="overview">
      <div className="overview-main">
        {status === undefined ? (
          <p className="page-note" aria-busy="true">
            Reading its status…
          </p>
        ) : (
          <dl className="facts">
            <div>
              <dt>Since</dt>
              <dd>
                {status.since === null ? (
                  'between runs'
                ) : (
                  <time dateTime={status.since} title={formatDateTime(status.since)}>
                    {formatSince(status.since)}
                  </time>
                )}
              </dd>
            </div>
            <div>
              <dt>Input in use</dt>
              <dd className="mono facts-url">
                {active === undefined ? 'none' : `${status.active_input + 1}: ${redactUrl(active)}`}
              </dd>
            </div>
            <div>
              <dt>Input switches</dt>
              <dd className="num">{formatCount(status.input_switches)}</dd>
            </div>
            <div>
              <dt>Generation</dt>
              <dd>
                {formatCount(status.generation)}
                <span className="facts-sub">
                  {`${formatCount(status.rebuilds)} rebuilt for edits, ${formatCount(status.restarts)} restarted after failures`}
                </span>
              </dd>
            </div>
            <div>
              <dt>Viewers</dt>
              <dd>
                {formatCount(viewersOf(status))}
                {outputs.length > 0 && (
                  <span className="facts-sub">
                    {`${outputs.map(([k, v]) => `${OUTPUT_LABEL[k] ?? k} ${formatCount(v)}`).join(', ')}`}
                  </span>
                )}
              </dd>
            </div>
            <div>
              <dt>Tracks</dt>
              <dd>
                {status.tracks.length === 0 ? 'none yet' : status.tracks.map((t) => `${t.kind} ${t.codec}`).join(', ')}
              </dd>
            </div>
            {status.transcoder !== undefined && (
              <div>
                <dt>Transcoder</dt>
                <dd>
                  {status.transcoder.pid > 0 ? 'running' : 'not running'}
                  <span className="facts-sub">
                    {`${formatCount(status.transcoder.spawns)} starts, ${formatCount(status.transcoder.exits)} exits`}
                  </span>
                </dd>
              </div>
            )}
            {status.last_error !== undefined && status.last_error !== '' && (
              <div className="facts-wide">
                <dt>Last error</dt>
                <dd>
                  {redactText(status.last_error)}
                  {status.last_error_at !== undefined && (
                    <span className="facts-sub">
                      <time dateTime={status.last_error_at}>{formatDateTime(status.last_error_at)}</time>
                    </span>
                  )}
                </dd>
              </div>
            )}
          </dl>
        )}
        {status !== undefined && <PlayPanel name={name} resolved={resolved} status={status} />}
      </div>
      {interval > 0 && <Thumbnail name={name} intervalSec={interval} />}
    </div>
  );
}
