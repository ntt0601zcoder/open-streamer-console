import { Fragment, useDeferredValue, useId, useMemo, useState } from 'react';
import { useMetricsText, useSession } from '../api/queries';
import { groupsPresent } from '../features/metrics/groups';
import { filterByPrefix, type MetricFamily, parseMetrics } from '../features/metrics/parse';
import { redactText } from '../lib/redact';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { CopyButton } from '../ui/CopyButton';
import { ErrorBanner } from '../ui/ErrorBanner';
import { formatCount } from '../ui/format';
import { PageHeader } from '../ui/PageHeader';
import { TableScroll } from '../ui/TableScroll';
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

/** A metric name with a <wbr> after each underscore: where a narrow card may break it. */
function breakable(name: string) {
  const parts = name.split('_');
  return parts.map((p, i) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: the parts of one fixed name, in order.
    <Fragment key={i}>
      {p}
      {i < parts.length - 1 && (
        <>
          _<wbr />
        </>
      )}
    </Fragment>
  ));
}

function labelsText(labels: Record<string, string>): string {
  const parts = Object.entries(labels).map(([k, v]) => `${k}="${redactText(v)}"`);
  return parts.length === 0 ? '—' : parts.join(', ');
}

/** A family of one sample with no labels: its value goes in the header, with no table. */
const singleValue = (f: MetricFamily) => f.samples.length === 1 && Object.keys(f.samples[0]?.labels ?? {}).length === 0;

/**
 * One family in its grid column: a card (not a landmark: a server has
 * dozens) with its name as a heading under "Now", its type and help, and
 * its samples in a compact table, full width. A lone unlabelled value sits
 * in the header instead, and its card is a third of the row (half on a
 * medium screen), so the many single values read as a grid of stats.
 */
function Family({ f }: { f: MetricFamily }) {
  const single = singleValue(f);
  return (
    <div className={single ? 'col-md-6 col-xl-4 mx-col-single' : 'col-12 col-xxl-6'}>
      <div className={`card mx-family${single ? ' h-100' : ''}`}>
        <div className="card-header mx-family-head">
          <div className="mx-family-title">
            <h3 className="card-title mx-name mono">{breakable(f.name)}</h3>
            <p className="mx-help">
              <span className="badge">{f.type}</span> {redactText(f.help)}
            </p>
          </div>
          {single && <span className="mx-single">{valueText(f.samples[0]?.value ?? Number.NaN)}</span>}
        </div>
        {!single && (
          <TableScroll label={`Samples of ${f.name}`}>
            <table className="table table-vcenter card-table table-sm mx-table">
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
                    <td className="num mx-value">{valueText(s.value)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        )}
      </div>
    </div>
  );
}

/**
 * The metrics (R-CN13): where Prometheus scrapes them, a scrape job with
 * placeholder credentials, and the exposition as this user reads it now,
 * filtered by a name prefix, which a family group's button sets (and a
 * second press clears). It is read on open and on Refresh.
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
  const groups = useMemo(() => (families === undefined ? [] : groupsPresent(families)), [families]);
  if (session === null) return null;
  const url = scrapeUrl(session.server.url);
  const snippet = scrapeSnippet(session.server.url);

  return (
    <section className="os-page mx">
      <PageHeader pretitle="Live" title="Metrics" />
      <div className="row row-cards">
        <div className="col-12">
          <Card title="Scrape with Prometheus" className="mx-scrape">
            <div className="row g-4">
              <div className="col-md-6 mx-scrape-where">
                <div className="mx-url">
                  <span className="subheader">Scrape URL</span>
                  <div className="mx-url-row">
                    <code className="mono">{url}</code>
                    <CopyButton text={url} name="Copy the scrape URL" />
                  </div>
                </div>
                <p className="text-secondary m-0">
                  It asks for a sign-in like the API. Give Prometheus a viewer user of its own, and put its name and
                  password in place of the placeholders.
                </p>
              </div>
              <div className="col-md-6">
                <figure className="mx-job">
                  <figcaption className="subheader">Prometheus scrape job</figcaption>
                  <pre className="mx-snippet mono">{snippet}</pre>
                </figure>
                <CopyButton text={snippet} label="Copy the job" />
              </div>
            </div>
          </Card>
        </div>

        <div className="col-12">
          <section className="mx-now" aria-labelledby="mx-now-title">
            <div className="card mx-now-bar">
              <div className="card-header toolbar mx-toolbar">
                <h2 id="mx-now-title" className="card-title">
                  Now
                </h2>
                <label className="toolbar-field" htmlFor={filterId}>
                  <span>Name starts with</span>
                </label>
                <input
                  id={filterId}
                  className="input input--mono mx-filter"
                  placeholder="openstreamer_"
                  autoComplete="off"
                  spellCheck={false}
                  value={prefix}
                  onChange={(e) => setPrefix(e.target.value)}
                />
                {groups.length > 0 && (
                  // biome-ignore lint/a11y/useSemanticElements: a group of toggle buttons, not a form fieldset.
                  <div className="nav nav-segmented mx-groups" role="group" aria-label="Show">
                    {groups.map((g) => {
                      const on = prefix === g.prefix;
                      return (
                        <button
                          key={g.prefix}
                          type="button"
                          className={`nav-link mx-group${on ? ' active' : ''}`}
                          aria-pressed={on}
                          onClick={() => setPrefix(on ? '' : g.prefix)}
                        >
                          {g.label}
                        </button>
                      );
                    })}
                  </div>
                )}
                {shown !== undefined && families !== undefined && (
                  <p className="toolbar-count">
                    {shown.length === families.length
                      ? `${formatCount(families.length)} metrics`
                      : `${formatCount(shown.length)} of ${formatCount(families.length)} metrics`}
                  </p>
                )}
                <Button
                  size="sm"
                  icon="refresh"
                  className="toolbar-end"
                  busy={q.isFetching}
                  onClick={() => void q.refetch()}
                >
                  Refresh
                </Button>
              </div>
            </div>
            {q.error !== null && <ErrorBanner error={q.error} onRetry={() => void q.refetch()} />}
            {shown === undefined ? (
              q.error === null && (
                <p className="page-note" aria-busy="true">
                  Reading the metrics…
                </p>
              )
            ) : shown.length === 0 ? (
              <div className="card">
                <p className="card-body text-secondary m-0">
                  {shownPrefix.trim() === ''
                    ? 'The server reported no metric.'
                    : `No metric name starts with ${shownPrefix.trim()}.`}
                </p>
              </div>
            ) : (
              <div className="row row-cards mx-families">
                {shown.map((f) => (
                  <Family key={f.name} f={f} />
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </section>
  );
}
