import { useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useState } from 'react';
import { Link, useLocation } from 'wouter';
import { ApiError } from '../api/client';
import { type Status, type Stream, useResolved, useSession, useStatus, useStream, useV201 } from '../api/queries';
import { leaveNow } from '../app/leaveGuard';
import { allowed } from '../app/routes';
import { useCan } from '../app/useCan';
import { recordsDvr } from '../features/play/dvrWindow';
import { PlayPanel } from '../features/play/PlayPanel';
import { deleteStream, kickPublisher, makePermanent, refreshStream } from '../features/streams/actions';
import { ConfigView } from '../features/streams/config/ConfigView';
import type { LiveFacts } from '../features/streams/config/values';
import { Description } from '../features/streams/Description';
import { DocumentView } from '../features/streams/DocumentView';
import { HealthBadge } from '../features/streams/HealthBadge';
import { failedOf, type Health, healthOf, NO_HEALTH, useInputMemos } from '../features/streams/health';
import { labelsOf, StreamTitle, TagChips } from '../features/streams/labels';
import { NowCard } from '../features/streams/NowCard';
import { RestartAction } from '../features/streams/RestartAction';
import { StateAction } from '../features/streams/StateAction';
import { StreamEvents } from '../features/streams/StreamEvents';
import { StreamGone } from '../features/streams/StreamGone';
import { StreamSessions } from '../features/streams/StreamSessions';
import { canSwitch, measuring } from '../features/streams/stats';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { ErrorBanner } from '../ui/ErrorBanner';
import { formatDateTime, formatSince } from '../ui/format';
import { Icon } from '../ui/icons';
import { PageHeader } from '../ui/PageHeader';
import { type LampState, StatusLamp } from '../ui/StatusLamp';
import { useToast } from '../ui/Toasts';

const LIVE = { live: true } as const;
const is404 = (e: unknown) => e instanceof ApiError && e.status === 404;
const seg = encodeURIComponent;

/**
 * The live read the page shares with its cards: the status, its time,
 * whether the last read failed, the inputs seen failing and the label
 * (health.ts, from the input memory the Streams list shares).
 */
interface LiveRead {
  status: Status | undefined;
  at: number;
  failed: boolean;
  inputsFailed: readonly number[];
  /** The generation is still measuring at this read (stats.ts). */
  measuring: boolean;
  health: Health;
}

/**
 * One stream (R-CN13, and the amendment of 2026-12-14): the player and a
 * Now card at the top, then the stream's whole configuration as
 * read-only cards with its live state beside it, then its sessions and
 * recent events, then the documents as written and as resolved. Editing is on its own page, behind Edit.
 *
 * The raw record (with its ETag) is read beside /resolved, and the
 * status live. A runtime stream has no record (GET is 404 and its status
 * says runtime): it is shown from /resolved, and an editor may make it
 * permanent or kick its publisher. Editors of a configured stream get
 * Edit, Disable/Enable, Delete and, with a publish:// input, Kick
 * publisher, and on a v2.0.1 server Restart, on a runtime stream too. A
 * viewer gets the DVR link only.
 */
export function StreamDetail({ name }: { name: string }) {
  const raw = useStream(name);
  const resolved = useResolved(name);
  const status = useStatus(name, LIVE);
  const memos = useInputMemos();
  // Noting a read (with its time) is idempotent, so it may run in render.
  const memo = status.data === undefined ? undefined : memos.note(status.data, status.dataUpdatedAt);
  const live: LiveRead = {
    status: status.data,
    at: status.dataUpdatedAt,
    failed: status.errorUpdatedAt > status.dataUpdatedAt,
    inputsFailed: failedOf(status.data, memo),
    measuring: status.data !== undefined && measuring(status.data, status.dataUpdatedAt, memo?.generation),
    health: status.data === undefined ? NO_HEALTH : healthOf(status.data, memo),
  };

  const runtime = is404(raw.error) && status.data?.runtime === true;
  const gone = is404(raw.error) && (is404(status.error) || (status.data !== undefined && status.data.runtime !== true));
  const error = (!is404(raw.error) && raw.error) || (!is404(resolved.error) && resolved.error) || null;

  let body: ReactNode;
  if (gone) body = <StreamGone name={name} />;
  else if (error !== null)
    body = (
      <ErrorBanner
        error={error}
        onRetry={() => {
          void raw.refetch();
          void resolved.refetch();
        }}
      />
    );
  else if (runtime && resolved.data !== undefined)
    body = <RuntimeDetail name={name} resolved={resolved.data} live={live} />;
  else if (raw.data !== undefined && resolved.data !== undefined)
    body = (
      <ConfiguredDetail
        key={name}
        name={name}
        raw={raw.data.data}
        etag={raw.data.etag}
        resolved={resolved.data}
        live={live}
      />
    );
  else
    body = (
      <>
        <PageHeader pretitle={<StreamsLink />} title={name} titleClassName="font-monospace sd-name" />
        <p className="page-note" aria-busy="true">
          Reading the stream…
        </p>
      </>
    );

  return <section className="os-page sd">{body}</section>;
}

/** The pretitle: the way back up to the list. */
function StreamsLink() {
  return (
    <Link href="/streams" className="pretitle-link">
      Streams
    </Link>
  );
}

/**
 * The page header: the title with the name, or the name alone, then the
 * lamp, Exhausted or Degraded, how long it has been up (while running
 * only), the Runtime badge and the template, then the description and the
 * tags, each a link to the streams that have it; the role's actions at the
 * end, with the DVR link first when the stream records and the role may
 * open that page.
 */
function Head({
  name,
  labels = {},
  state,
  health,
  since,
  template,
  runtime,
  dvr,
  children,
}: {
  name: string;
  /** The stream's own record: its title, description and tags are read. */
  labels?: Pick<Stream, 'title' | 'description' | 'tags'>;
  state: LampState;
  health: Health;
  since: string | null | undefined;
  template: string;
  runtime: boolean;
  dvr: boolean;
  children?: ReactNode;
}) {
  const role = useSession()?.role;
  const dvrHref = `/dvr/${seg(name)}`;
  const dvrLink = dvr && role !== undefined && allowed(dvrHref, role);
  const { title, tags } = labelsOf(labels);
  return (
    <PageHeader
      pretitle={<StreamsLink />}
      title={
        // One box: the heading lays its children out in a row.
        <span>
          <StreamTitle name={name} title={title} />
        </span>
      }
      titleClassName={title === undefined ? 'font-monospace sd-name' : 'sd-name'}
      actions={
        dvrLink || children !== undefined ? (
          <>
            {dvrLink && (
              <Link href={dvrHref} className="btn btn--secondary">
                <Icon name="dvr" />
                DVR
              </Link>
            )}
            {children}
          </>
        ) : undefined
      }
    >
      <div className="sd-meta">
        <StatusLamp state={state} />
        {state !== 'disabled' && <HealthBadge health={health} />}
        {since !== null && since !== undefined && state === 'running' && (
          <span className="badge sd-uptime" title={`Up since ${formatDateTime(since)}`}>
            {`up ${formatSince(since)}`}
          </span>
        )}
        {runtime && <span className="badge">Runtime</span>}
        {template !== '' && (
          <span className="sd-template">
            Template{' '}
            {role !== undefined && allowed('/config', role) ? (
              <Link href={`/config?tab=templates&t=${encodeURIComponent(template)}`} className="font-monospace">
                {template}
              </Link>
            ) : (
              <span className="font-monospace">{template}</span>
            )}
          </span>
        )}
      </div>
      <Description text={labels.description} />
      <TagChips tags={tags} links />
    </PageHeader>
  );
}

/** Whether the stream reads its publisher (a publish:// input), so it can have one to kick. */
export const readsPublish = (s: Stream) => (s.inputs ?? []).some((i) => i.url.toLowerCase().startsWith('publish://'));

const stateOf = (status: Status | undefined, disabled: boolean): LampState =>
  disabled ? 'disabled' : (status?.state ?? 'stopped');

/** The player beside the Now card, then the configuration, its sessions and recent events, then the documents. */
function Body({
  name,
  raw,
  etag,
  resolved,
  live,
  runtime,
}: {
  name: string;
  raw: Stream;
  etag?: string | undefined;
  resolved: Stream;
  live: LiveRead;
  runtime: boolean;
}) {
  const v201 = useV201(live.status);
  const facts: LiveFacts = { status: live.status, failed: live.inputsFailed };
  return (
    <>
      <div className="row row-cards sd-top">
        <div className="col-xl-8">
          {live.status === undefined ? (
            <Card title="Play">
              <p className="page-note" aria-busy="true">
                Reading its status…
              </p>
            </Card>
          ) : (
            <PlayPanel name={name} resolved={resolved} status={live.status} />
          )}
        </div>
        <div className="col-xl-4">
          <NowCard
            name={name}
            status={live.status}
            statusAt={live.at}
            statusFailed={live.failed}
            failed={live.inputsFailed}
            measuring={live.measuring}
            resolved={resolved}
            {...(runtime ? {} : { raw, etag })}
          />
        </div>
      </div>
      <ConfigView name={name} raw={raw} resolved={resolved} live={facts} runtime={runtime} />
      <div className="row row-deck row-cards sd-live">
        <div className="col-xl-7">
          <StreamSessions name={name} />
        </div>
        <div className="col-xl-5">
          <StreamEvents name={name} />
        </div>
      </div>
      <div className="card sd-docs-card">
        <details className="sd-docs">
          <summary className="card-header">
            <span className="card-title">Documents: as written and as it runs</span>
          </summary>
          <div className="card-body">
            <DocumentView raw={raw} resolved={resolved} runtime={runtime} v201={v201} />
          </div>
        </details>
      </div>
    </>
  );
}

function ConfiguredDetail({
  name,
  raw,
  etag,
  resolved,
  live,
}: {
  name: string;
  raw: Stream;
  etag: string | undefined;
  resolved: Stream;
  live: LiveRead;
}) {
  const can = useCan();
  const [deleting, setDeleting] = useState(false);

  return (
    <>
      <Head
        name={name}
        labels={raw}
        state={stateOf(live.status, raw.disabled === true)}
        health={live.health}
        since={live.status?.since}
        template={raw.template ?? ''}
        runtime={false}
        dvr={recordsDvr(resolved)}
      >
        {can.write && (
          <>
            <Link href={`/streams/${seg(name)}/edit`} className="btn btn-primary btn--primary">
              Edit
            </Link>
            <StateAction name={name} raw={raw} etag={etag} />
            {canSwitch(live.status) && raw.disabled !== true && <RestartAction name={name} />}
            {readsPublish(resolved) && <KickPublisher name={name} />}
            <Button variant="quiet" icon="trash" onClick={() => setDeleting(true)}>
              Delete
            </Button>
          </>
        )}
      </Head>
      <Body name={name} raw={raw} etag={etag} resolved={resolved} live={live} runtime={false} />
      {deleting && <DeleteDialog name={name} etag={etag} onDone={() => setDeleting(false)} />}
    </>
  );
}

/** Asks for the name, then deletes with If-Match and goes to Streams. A refusal stays in the dialog. */
function DeleteDialog({ name, etag, onDone }: { name: string; etag: string | undefined; onDone(): void }) {
  const toast = useToast();
  const client = useQueryClient();
  const [, navigate] = useLocation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      await deleteStream(name, etag, client);
      toast({ text: `Deleted ${name}` });
      // The stream is gone, and with it any unsaved edit of it: no leave question.
      leaveNow(() => navigate('/streams'));
    } catch (err) {
      setBusy(false);
      if (err instanceof ApiError && err.status === 412) {
        setError('This stream was changed after you opened it. Look at the change, then delete again.');
        void refreshStream(name, client);
      } else setError(err);
    }
  };
  return (
    <ConfirmDialog
      open
      title={`Delete ${name}?`}
      confirmLabel="Delete"
      danger
      busy={busy}
      requireText={name}
      onConfirm={() => void confirm()}
      onCancel={onDone}
    >
      <p>Its viewers are cut off, and it leaves the config file.</p>
      {error !== null && <ErrorBanner error={error} />}
    </ConfirmDialog>
  );
}

/**
 * Kick publisher (R-CN13): every publish session of the stream ends and
 * is held off for 60 s. Offered on runtime streams and on configured
 * streams with a publish:// input.
 */
function KickPublisher({ name, runtime = false }: { name: string; runtime?: boolean }) {
  const toast = useToast();
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      const n = await kickPublisher(name, client);
      toast(
        n === 0
          ? { text: `No publisher was connected to ${name}`, tone: 'warn' }
          : { text: n === 1 ? `Kicked the publisher of ${name}` : `Kicked ${n} publishers of ${name}` },
      );
      setOpen(false);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Button onClick={() => setOpen(true)}>Kick publisher</Button>
      <ConfirmDialog
        open={open}
        title={`Kick the publisher of ${name}?`}
        confirmLabel="Kick publisher"
        danger
        busy={busy}
        onConfirm={() => void run()}
        onCancel={() => {
          setOpen(false);
          setError(null);
        }}
      >
        <p>
          {runtime
            ? 'Its publisher is cut off and held off for 60 s. The stream ends 30 s after its publisher leaves.'
            : 'Its publisher is cut off and held off for 60 s on every publish protocol.'}
        </p>
        {error !== null && <ErrorBanner error={error} />}
      </ConfirmDialog>
    </>
  );
}

function RuntimeDetail({ name, resolved, live }: { name: string; resolved: Stream; live: LiveRead }) {
  const can = useCan();
  const toast = useToast();
  const client = useQueryClient();
  const template = live.status?.template ?? resolved.template ?? '';
  const raw: Stream = template === '' ? { name } : { name, template };
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const permanent = async () => {
    setBusy(true);
    setError(null);
    try {
      await makePermanent(name, resolved, client);
      toast({ text: `Made ${name} permanent: it is in the config now` });
      setAsk(false);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Head
        name={name}
        state={stateOf(live.status, false)}
        health={live.health}
        since={live.status?.since}
        template={template}
        runtime
        dvr={recordsDvr(resolved)}
      >
        {can.write && (
          <>
            {canSwitch(live.status) && <RestartAction name={name} />}
            <KickPublisher name={name} runtime />
            <Button variant="primary" onClick={() => setAsk(true)}>
              Make permanent
            </Button>
          </>
        )}
      </Head>
      <p className="page-note sd-runtime-note">
        Made by a publish and held in memory: it ends 30 s after its publisher leaves, and it has nothing to edit or
        delete.
      </p>
      <Body name={name} raw={raw} resolved={resolved} live={live} runtime />
      <ConfirmDialog
        open={ask}
        title={`Make ${name} permanent?`}
        confirmLabel="Make permanent"
        busy={busy}
        onConfirm={() => void permanent()}
        onCancel={() => {
          setAsk(false);
          setError(null);
        }}
      >
        <p>
          It is written to the config file with every unit it runs now, and it keeps{' '}
          {template === '' ? (
            'no template'
          ) : (
            <>
              template <span className="mono">{template}</span>
            </>
          )}
          . The units written now no longer follow the template's changes; a unit the template adds later is still
          inherited.
        </p>
        <p>From then on its publishers need a publish token.</p>
        {error !== null && <ErrorBanner error={error} />}
      </ConfirmDialog>
    </>
  );
}
