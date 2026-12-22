import type { components } from '../../api/schema';
import { Button } from '../../ui/Button';
import { TableScroll } from '../../ui/TableScroll';

export type ApplyResultDoc = components['schemas']['ApplyResult'];
export type Applied = components['schemas']['Outcome']['applied'];

/** What each of stream.Outcome.Applied's nine values did, in the operator's words (R-CN13, M-4). */
export const APPLIED_TEXT: Record<Applied, string> = {
  created: 'Created: the stream is new',
  started: 'Enabled: the stream started',
  stopped: 'Disabled: the stream stopped',
  unchanged: 'Unchanged',
  metadata: 'Title, description or tags changed: nothing that runs was touched',
  outputs: 'Outputs changed in place: the other outputs kept their viewers',
  live: 'Changed while running: no viewer was cut',
  rebuild: 'Rebuilt: its viewers reconnected',
  deleted: 'Deleted: the stream is gone',
};

/** The keys under server.api.cors: the console's cross-origin access, which only a restart changes (R-CN5). */
const isCors = (k: string) => k === 'server.api.cors' || k.startsWith('server.api.cors.');

/**
 * What an apply or a reload did: each stream that changed with its
 * outcome, the unchanged ones counted, and every restart_required key.
 */
export function ApplyResult({
  title,
  result,
  onDismiss,
}: {
  title: string;
  result: ApplyResultDoc;
  onDismiss(): void;
}) {
  const changed = result.streams.filter((s) => s.applied !== 'unchanged');
  const unchanged = result.streams.filter((s) => s.applied === 'unchanged');
  const restart = result.restart_required;
  return (
    <section className="card cfg-result" aria-label={title}>
      <div className="card-status-start bg-success" />
      <div className="card-header">
        <h2 className="card-title">{title}</h2>
        <div className="card-actions">
          <Button size="sm" variant="quiet" onClick={onDismiss}>
            Dismiss
          </Button>
        </div>
      </div>
      {changed.length > 0 && (
        <TableScroll label="Streams the change reached" className="table-responsive">
          <table className="table card-table table-vcenter cfg-outcomes">
            <caption className="visually-hidden">Streams the change reached</caption>
            <thead>
              <tr>
                <th scope="col">Stream</th>
                <th scope="col">Applied as</th>
                <th scope="col">What happened</th>
              </tr>
            </thead>
            <tbody>
              {changed.map((s) => (
                <tr key={s.name}>
                  <td className="mono">{s.name}</td>
                  <td>
                    <span className="badge" data-applied={s.applied}>
                      {s.applied}
                    </span>
                  </td>
                  <td>{APPLIED_TEXT[s.applied]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      )}
      {(result.streams.length === 0 || unchanged.length > 0 || restart.length > 0) && (
        <div className="card-body cfg-result-body">
          {result.streams.length === 0 && <p>No stream is configured.</p>}
          {unchanged.length > 0 && (
            <details className="cfg-unchanged">
              <summary>
                {unchanged.length === 1 ? '1 stream unchanged' : `${unchanged.length} streams unchanged`}
              </summary>
              <p className="mono">{unchanged.map((s) => s.name).join(', ')}</p>
            </details>
          )}
          {restart.length > 0 && (
            <div className="cfg-restart" role="note">
              <p>
                <strong>Needs a restart.</strong> These server keys differ from the running ones and take effect when
                the server restarts:
              </p>
              <ul>
                {restart.map((k) => (
                  <li key={k} className="mono">
                    {k}
                  </li>
                ))}
              </ul>
              {restart.some(isCors) && (
                <p>Until then, browsers on other origins keep the cross-origin access the server started with.</p>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
