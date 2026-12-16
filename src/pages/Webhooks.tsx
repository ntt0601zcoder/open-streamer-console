import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'wouter';
import { ApiError, api } from '../api/client';
import { keyOf, useSession, useWebhooks, type Webhooks as WebhooksDoc } from '../api/queries';
import { allowed } from '../app/routes';
import { useCan } from '../app/useCan';
import { redactText } from '../lib/redact';
import { Button } from '../ui/Button';
import { EmptyState } from '../ui/EmptyState';
import { ErrorBanner, messageOf } from '../ui/ErrorBanner';
import { formatCount, formatDateTime } from '../ui/format';
import { TableScroll } from '../ui/TableScroll';
import { useToast } from '../ui/Toasts';
import '../features/webhooks/webhooks.css';

type Target = WebhooksDoc['targets'][number];
type State = 'disabled' | 'failing' | 'ok' | 'idle';

/**
 * How long after a queued test the state is read again, so its delivery (or
 * failure, which has no event of its own) shows without waiting for the
 * safety poll.
 */
export const TEST_REREAD_MS = 3_000;

/** The server's message for a full queue (internal/api/errors.go); other 503s are a stop or waiting logins. */
const QUEUE_FULL = /queue is full/i;

export const TEXT = {
  queued: 'Test queued',
  full: "The target's queue is full. Try again in a moment.",
  busy: 'The server is busy or stopping, so the test was not queued. Try again in a moment.',
  gone: 'No enabled target has this name now. The list is read again.',
} as const;

/** A target's state: off, failing (its latest attempt failed after its latest delivery), delivering, or not used yet. */
export function stateOf(t: Target): State {
  if (t.disabled) return 'disabled';
  if (
    t.last_error_at !== undefined &&
    (t.last_delivered_at === undefined || Date.parse(t.last_error_at) > Date.parse(t.last_delivered_at))
  )
    return 'failing';
  return t.last_delivered_at === undefined ? 'idle' : 'ok';
}

const STATE_TEXT: Record<State, string> = {
  disabled: 'Disabled',
  failing: 'Failing',
  ok: 'Delivering',
  idle: 'Nothing sent yet',
};
const STATE_TONE: Record<State, 'tally' | 'program' | 'off'> = {
  disabled: 'off',
  failing: 'tally',
  ok: 'program',
  idle: 'off',
};

/** A small lamp beside the state word, never colour alone (R-CN15). */
function StateCell({ state }: { state: State }) {
  return (
    <span className="lamp" data-tone={STATE_TONE[state]}>
      <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" focusable="false">
        {state === 'ok' ? (
          <circle cx="6" cy="6" r="5" fill="currentColor" />
        ) : state === 'failing' ? (
          <circle cx="6" cy="6" r="4.25" fill="none" stroke="currentColor" strokeWidth="1.5" />
        ) : (
          <rect x="2" y="5" width="8" height="2" fill="currentColor" />
        )}
      </svg>
      {STATE_TEXT[state]}
    </span>
  );
}

function TestButton({ t }: { t: Target }) {
  const toast = useToast();
  const session = useSession();
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const later = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(
    () => () => {
      if (later.current !== undefined) clearTimeout(later.current);
    },
    [],
  );
  const reread = () => {
    if (session !== null) void client.invalidateQueries({ queryKey: keyOf(session, ['webhooks']) });
  };
  const send = async () => {
    setBusy(true);
    try {
      await api(`/api/v1/webhooks/${encodeURIComponent(t.name)}/test`, { method: 'POST' });
      toast({ text: TEXT.queued });
      if (later.current !== undefined) clearTimeout(later.current);
      later.current = setTimeout(() => {
        later.current = undefined;
        reread();
      }, TEST_REREAD_MS);
    } catch (err) {
      if (err instanceof ApiError && err.status === 503)
        toast({ text: QUEUE_FULL.test(err.message) ? TEXT.full : TEXT.busy, tone: 'warn' });
      else if (err instanceof ApiError && err.status === 404) toast({ text: TEXT.gone, tone: 'warn' });
      else toast({ text: messageOf(err, session?.role), tone: 'error' });
    } finally {
      setBusy(false);
      reread();
    }
  };
  return (
    <Button
      variant="quiet"
      className="btn--compact"
      busy={busy}
      disabled={t.disabled}
      aria-label={`Send test to ${t.name}`}
      onClick={() => void send()}
    >
      Send test
    </Button>
  );
}

/**
 * Webhook targets (R-CN13): each target's state, queue, deliveries,
 * failures, drops and last error, and the event bus's counters. Targets
 * are edited in the config. An editor can queue a webhook.test event to
 * one target; the 202 means queued, and its delivery shows here.
 */
export function Webhooks() {
  const q = useWebhooks({ live: true });
  const can = useCan();
  const role = useSession()?.role;
  const data = q.data;

  return (
    <section className="os-page wh">
      <h1>Webhooks</h1>
      {q.error !== null && <ErrorBanner error={q.error} onRetry={() => void q.refetch()} />}
      {data === undefined ? (
        q.error === null && (
          <p className="page-note" aria-busy="true">
            Reading the webhooks…
          </p>
        )
      ) : (
        <>
          <section aria-labelledby="wh-bus-title">
            <h2 id="wh-bus-title" className="visually-hidden">
              Event bus
            </h2>
            <dl className="wh-bus">
              <div>
                <dt>Events published</dt>
                <dd className="num">{formatCount(data.events.published)}</dd>
              </div>
              <div>
                <dt>Dropped before any target</dt>
                <dd className="num">{formatCount(data.events.dropped)}</dd>
              </div>
            </dl>
          </section>
          {data.targets.length === 0 ? (
            <EmptyState
              title="No webhook targets."
              action={
                role !== undefined && allowed('/config', role) ? <Link href="/config">Open Config</Link> : undefined
              }
            >
              Targets are set in the config's webhooks section.
            </EmptyState>
          ) : (
            <TableScroll label="Webhook targets" className="table-wrap">
              <table className="table wh-table">
                <caption className="visually-hidden">Webhook targets</caption>
                <thead>
                  <tr>
                    <th scope="col">Name</th>
                    <th scope="col">Target</th>
                    <th scope="col">State</th>
                    <th scope="col" className="num">
                      Queued
                    </th>
                    <th scope="col" className="num">
                      Delivered
                    </th>
                    <th scope="col" className="num">
                      Failures
                    </th>
                    <th scope="col" className="num">
                      Dropped
                    </th>
                    <th scope="col">Last error</th>
                    {can.write && (
                      <th scope="col">
                        <span className="visually-hidden">Actions</span>
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {data.targets.map((t) => (
                    <tr key={t.name} data-name={t.name}>
                      <th scope="row" className="mono wh-name">
                        {t.name}
                      </th>
                      <td className="mono wh-target">
                        {t.kind === 'file' ? 'File ' : ''}
                        {redactText(t.target)}
                      </td>
                      <td>
                        <StateCell state={stateOf(t)} />
                        {t.last_delivered_at !== undefined && (
                          <span className="wh-sub">Last delivered {formatDateTime(t.last_delivered_at)}</span>
                        )}
                      </td>
                      <td className="num">{formatCount(t.queued)}</td>
                      <td className="num">{formatCount(t.delivered)}</td>
                      <td className="num">{formatCount(t.failures)}</td>
                      <td className="num">{formatCount(t.dropped)}</td>
                      <td className="wh-error">
                        {t.last_error === undefined || t.last_error === '' ? (
                          <span className="wh-sub">None</span>
                        ) : (
                          <>
                            {redactText(t.last_error)}
                            {t.last_error_at !== undefined && (
                              <span className="wh-sub">{formatDateTime(t.last_error_at)}</span>
                            )}
                          </>
                        )}
                      </td>
                      {can.write && (
                        <td className="wh-actions">
                          <TestButton t={t} />
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableScroll>
          )}
        </>
      )}
    </section>
  );
}
