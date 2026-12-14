import { useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useState } from 'react';
import { Link, useLocation } from 'wouter';
import { ApiError } from '../api/client';
import { type Status, type Stream, useResolved, useSession, useStatus, useStream } from '../api/queries';
import { leaveNow } from '../app/leaveGuard';
import { allowed } from '../app/routes';
import { useCan } from '../app/useCan';
import { PlayPanel } from '../features/play/PlayPanel';
import { deleteStream, kickPublisher, makePermanent, refreshStream } from '../features/streams/actions';
import { DocumentView } from '../features/streams/DocumentView';
import { JsonTab } from '../features/streams/JsonTab';
import { Overview } from '../features/streams/Overview';
import { EditorBar, EditorDialogs, useStreamEditor } from '../features/streams/SaveFlow';
import { StreamForm } from '../features/streams/StreamForm';
import { Button } from '../ui/Button';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { EmptyState } from '../ui/EmptyState';
import { ErrorBanner } from '../ui/ErrorBanner';
import { type LampState, StatusLamp } from '../ui/StatusLamp';
import { type Tab, Tabs } from '../ui/Tabs';
import { useToast } from '../ui/Toasts';

const LIVE = { live: true } as const;
const is404 = (e: unknown) => e instanceof ApiError && e.status === 404;

/**
 * One stream (R-CN13): the raw record (with its ETag) beside /resolved,
 * its status read live, and for editors the form, the JSON tab and
 * Delete. A runtime stream has no record (GET is 404 and its status says
 * runtime): it is read-only, shown from /resolved, and an editor may make
 * it permanent or kick its publisher. A viewer sees Overview and Document.
 */
export function StreamDetail({ name }: { name: string }) {
  const raw = useStream(name);
  const resolved = useResolved(name);
  const status = useStatus(name, LIVE);

  const runtime = is404(raw.error) && status.data?.runtime === true;
  const gone = is404(raw.error) && (is404(status.error) || (status.data !== undefined && status.data.runtime !== true));
  const error = (!is404(raw.error) && raw.error) || (!is404(resolved.error) && resolved.error) || null;

  let body: ReactNode;
  if (gone)
    body = (
      <EmptyState title={`No stream named ${name}`} action={<Link href="/streams">See every stream</Link>}>
        It may have been deleted, or, for a runtime stream, ended 30 s after its publisher left.
      </EmptyState>
    );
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
    body = <RuntimeDetail name={name} resolved={resolved.data} status={status.data} />;
  else if (raw.data !== undefined && resolved.data !== undefined)
    body = (
      <ConfiguredDetail
        key={name}
        name={name}
        raw={raw.data.data}
        etag={raw.data.etag}
        resolved={resolved.data}
        status={status.data}
      />
    );
  else
    body = (
      <>
        <h1 className="mono">{name}</h1>
        <p className="page-note" aria-busy="true">
          Reading the stream…
        </p>
      </>
    );

  return <section className="os-page sd">{body}</section>;
}

/**
 * Whether the stream records: its resolved dvr.retention_hours is above 0,
 * which is what the server's DVR read calls enabled. A template's dvr
 * counts, so resolved is the document the stream runs.
 */
export const recordsDvr = (resolved: Stream) => (resolved.dvr?.retention_hours ?? 0) > 0;

/**
 * The heading: name, lamp, the Runtime badge, the template, and a link to
 * the stream's DVR page when it records and the role may open that page,
 * with the role's actions at the end.
 */
function Head({
  name,
  state,
  template,
  runtime,
  dvr,
  children,
}: {
  name: string;
  state: LampState;
  template: string;
  runtime: boolean;
  dvr: boolean;
  children?: ReactNode;
}) {
  const role = useSession()?.role;
  const dvrHref = `/dvr/${encodeURIComponent(name)}`;
  return (
    <header className="sd-head">
      <div className="sd-title">
        <h1 className="mono">{name}</h1>
        <StatusLamp state={state} />
        {runtime && <span className="badge">Runtime</span>}
        {template !== '' && (
          <span className="sd-template">
            Template{' '}
            {role !== undefined && allowed('/config', role) ? (
              <Link href="/config" className="mono">
                {template}
              </Link>
            ) : (
              <span className="mono">{template}</span>
            )}
          </span>
        )}
        {dvr && role !== undefined && allowed(dvrHref, role) && (
          <Link href={dvrHref} className="sd-dvr">
            DVR
          </Link>
        )}
      </div>
      {children !== undefined && <div className="sd-actions">{children}</div>}
    </header>
  );
}

/** Whether the stream reads its publisher (a publish:// input), so it can have one to kick. */
export const readsPublish = (s: Stream) => (s.inputs ?? []).some((i) => i.url.toLowerCase().startsWith('publish://'));

const stateOf = (status: Status | undefined, disabled: boolean): LampState =>
  disabled ? 'disabled' : (status?.state ?? 'stopped');

function ConfiguredDetail({
  name,
  raw,
  etag,
  resolved,
  status,
}: {
  name: string;
  raw: Stream;
  etag: string | undefined;
  resolved: Stream;
  status: Status | undefined;
}) {
  const can = useCan();
  const ed = useStreamEditor(name, raw, etag, resolved);
  const [tab, setTab] = useState('overview');
  const [deleting, setDeleting] = useState(false);

  const tabs: Tab[] = [
    { id: 'overview', label: 'Overview', panel: <Overview name={name} status={status} resolved={resolved} /> },
    { id: 'document', label: 'Document', panel: <DocumentView raw={raw} resolved={resolved} /> },
  ];
  if (can.write) {
    tabs.push({
      id: 'edit',
      label: ed.dirty ? 'Edit (unsaved)' : 'Edit',
      panel: (
        <div className="sd-edit">
          <StreamForm draft={ed.doc} onChange={ed.setDoc} raw={ed.base} resolved={resolved} errors={ed.fieldErrors} />
          <EditorBar ed={ed} onSave={() => ed.save(ed.doc)} />
        </div>
      ),
    });
    tabs.push({ id: 'json', label: 'JSON', panel: <JsonTab ed={ed} /> });
  }

  return (
    <>
      <Head
        name={name}
        state={stateOf(status, raw.disabled === true)}
        template={raw.template ?? ''}
        runtime={false}
        dvr={recordsDvr(resolved)}
      >
        {can.write && readsPublish(resolved) && <KickPublisher name={name} />}
        {can.write && (
          <Button variant="quiet" onClick={() => setDeleting(true)}>
            Delete
          </Button>
        )}
      </Head>
      {status !== undefined && <PlayPanel name={name} resolved={resolved} status={status} />}
      <Tabs label={`${name} views`} tabs={tabs} selected={tab} onSelect={setTab} />
      <EditorDialogs ed={ed} />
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

function RuntimeDetail({ name, resolved, status }: { name: string; resolved: Stream; status: Status | undefined }) {
  const can = useCan();
  const toast = useToast();
  const client = useQueryClient();
  const template = status?.template ?? resolved.template ?? '';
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

  const tabs: Tab[] = [
    { id: 'overview', label: 'Overview', panel: <Overview name={name} status={status} resolved={resolved} /> },
    { id: 'document', label: 'Document', panel: <DocumentView raw={raw} resolved={resolved} runtime /> },
  ];

  return (
    <>
      <Head name={name} state={stateOf(status, false)} template={template} runtime dvr={recordsDvr(resolved)}>
        {can.write && (
          <>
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
      {status !== undefined && <PlayPanel name={name} resolved={resolved} status={status} />}
      <Tabs label={`${name} views`} tabs={tabs} />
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
