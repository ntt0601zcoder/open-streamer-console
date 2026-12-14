import { useDeferredValue, useId, useMemo, useState } from 'react';
import { useMetricsText, useSession } from '../api/queries';
import { filterByPrefix, type MetricFamily, parseMetrics } from '../features/metrics/parse';
import { redactText } from '../lib/redact';
import { Button } from '../ui/Button';
import { CopyButton } from '../ui/CopyButton';
import { ErrorBanner } from '../ui/ErrorBanner';
import { formatCount } from '../ui/format';
import '../features/metrics/metrics.css';

/** The scrape URL of a server: its address plus /metrics, behind any path prefix. */
export function scrapeUrl(server: string): string {
  return `${server.replace(/\/+$/, '')}/metrics`;
}

/**
 * A Prometheus scrape job for the server. The credentials are
 * placeholders, never the signed-in user's: Prometheus should sign in as
 * a viewer of its own.
 */
export function scrapeSnippet(server: string): string {
  const u = new URL(scrapeUrl(server));
  return [
    'scrape_configs:',
    '  - job_name: open-streamer',
    `    scheme: ${u.protocol.replace(':', '')}`,
    `    metrics_path: ${u.pathname}`,
    '    static_configs:',
    `      - targets: ["${u.host}"]`,
    '    basic_auth:',
    '      username: "<user>"',
    '      password: "<password>"',
  ].join('\n');
}

const fmt = new Intl.NumberFormat('en-US', { maximumFractionDigits: 6 });
function valueText(v: number): string {
  if (Number.isNaN(v)) return 'NaN';
  if (v === Number.POSITIVE_INFINITY) return '+Inf';
  if (v === Number.NEGATIVE_INFINITY) return '-Inf';
  return fmt.format(v);
}

function labelsText(labels: Record<string, string>): string {
  const parts = Object.entries(labels).map(([k, v]) => `${k}="${redactText(v)}"`);
  return parts.length === 0 ? '—' : parts.join(', ');
}

/** One family: a heading under "Now" (not a landmark: a server has dozens), its type and help, its samples. */
function Family({ f }: { f: MetricFamily }) {
  return (
    <div className="mx-family">
      <h3 className="mx-name mono">{f.name}</h3>
      <p className="mx-help">
        <span className="badge">{f.type}</span> {redactText(f.help)}
      </p>
      <div className="table-wrap">
        <table className="table mx-table">
          <caption className="visually-hidden">Samples of {f.name}</caption>
          <thead>
            <tr>
              <th scope="col">Labels</th>
              <th scope="col" className="num">
                Value
              </th>
            </tr>
          </thead>
          <tbody>
            {f.samples.map((s, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: a family's series are unique and keep their order per read.
              <tr key={i}>
                <td className="mono mx-labels">{labelsText(s.labels)}</td>
                <td className="num">{valueText(s.value)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/**
 * The metrics (R-CN13): where Prometheus scrapes them, a scrape job with
 * placeholder credentials, and the exposition as this user reads it now,
 * filtered by a name prefix. It is read on open and on Refresh.
 */
export function Metrics() {
  const session = useSession();
  const q = useMetricsText();
  const [prefix, setPrefix] = useState('');
  const shownPrefix = useDeferredValue(prefix);
  const filterId = useId();
  const families = useMemo(() => (typeof q.data === 'string' ? parseMetrics(q.data) : undefined), [q.data]);
  const shown = useMemo(
    () => (families === undefined ? undefined : filterByPrefix(families, shownPrefix)),
    [families, shownPrefix],
  );
  if (session === null) return null;
  const url = scrapeUrl(session.server.url);
  const snippet = scrapeSnippet(session.server.url);

  return (
    <section className="os-page mx">
      <h1>Metrics</h1>
      <section className="mx-scrape" aria-labelledby="mx-scrape-title">
        <h2 id="mx-scrape-title">Scrape with Prometheus</h2>
        <p className="mx-url">
          <span>Scrape URL</span> <code className="mono">{url}</code>{' '}
          <CopyButton text={url} name="Copy the scrape URL" />
        </p>
        <p className="page-note">
          It asks for a sign-in like the API. Give Prometheus a viewer user of its own, and put its name and password in
          place of the placeholders.
        </p>
        <figure className="mx-job">
          <figcaption className="visually-hidden">Prometheus scrape job</figcaption>
          <pre className="mx-snippet mono">{snippet}</pre>
        </figure>
        <CopyButton text={snippet} label="Copy the job" />
      </section>

      <section className="mx-now" aria-labelledby="mx-now-title">
        <h2 id="mx-now-title">Now</h2>
        <div className="toolbar">
          <label className="toolbar-field" htmlFor={filterId}>
            <span>Name starts with</span>
          </label>
          <input
            id={filterId}
            className="input input--mono"
            placeholder="openstreamer_"
            autoComplete="off"
            spellCheck={false}
            value={prefix}
            onChange={(e) => setPrefix(e.target.value)}
          />
          <Button busy={q.isFetching} onClick={() => void q.refetch()}>
            Refresh
          </Button>
          {shown !== undefined && families !== undefined && (
            <p className="toolbar-count">
              {shown.length === families.length
                ? `${formatCount(families.length)} metrics`
                : `${formatCount(shown.length)} of ${formatCount(families.length)} metrics`}
            </p>
          )}
        </div>
        {q.error !== null && <ErrorBanner error={q.error} onRetry={() => void q.refetch()} />}
        {shown === undefined ? (
          q.error === null && (
            <p className="page-note" aria-busy="true">
              Reading the metrics…
            </p>
          )
        ) : shown.length === 0 ? (
          <p className="page-note">
            {shownPrefix.trim() === ''
              ? 'The server reported no metric.'
              : `No metric name starts with ${shownPrefix.trim()}.`}
          </p>
        ) : (
          shown.map((f) => <Family key={f.name} f={f} />)
        )}
      </section>
    </section>
  );
}
