import { useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useState } from 'react';
import { Link, useLocation } from 'wouter';
import { ApiError } from '../api/client';
import { type Status, type Stream, useResolved, useSession, useStatus, useStream } from '../api/queries';
import { allowed } from '../app/routes';
import { useCan } from '../app/useCan';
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

  return <section className="page sd">{body}</section>;
}

/** The heading: name, lamp, the Runtime badge and the template, with the role's actions at the end. */
function Head({
  name,
  state,
  template,
  runtime,
  children,
}: {
  name: string;
  state: LampState;
  template: string;
  runtime: boolean;
  children?: ReactNode;
}) {
  const role = useSession()?.role;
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
      </div>
      {children !== undefined && <div className="sd-actions">{children}</div>}
    </header>
  );
}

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
      <Head name={name} state={stateOf(status, raw.disabled === true)} template={raw.template ?? ''} runtime={false}>
        {can.write && (
          <Button variant="quiet" onClick={() => setDeleting(true)}>
            Delete
          </Button>
        )}
      </Head>
      <Tabs label={`${name} views`} tabs={tabs} selected={tab} onSelect={setTab} />
      <EditorDialogs ed={ed} resolved={resolved} />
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
      navigate('/streams');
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

function RuntimeDetail({ name, resolved, status }: { name: string; resolved: Stream; status: Status | undefined }) {
  const can = useCan();
  const toast = useToast();
  const client = useQueryClient();
  const template = status?.template ?? resolved.template ?? '';
  const raw: Stream = template === '' ? { name } : { name, template };
  const [ask, setAsk] = useState<'permanent' | 'kick' | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const run = async (what: 'permanent' | 'kick') => {
    setBusy(true);
    setError(null);
    try {
      if (what === 'permanent') {
        await makePermanent(name, resolved, client);
        toast({ text: `Made ${name} permanent: it is in the config now` });
      } else {
        const n = await kickPublisher(name, client);
        toast(
          n === 0
            ? { text: `No publisher was connected to ${name}`, tone: 'warn' }
            : { text: n === 1 ? `Kicked the publisher of ${name}` : `Kicked ${n} publishers of ${name}` },
        );
      }
      setAsk(null);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };
  const close = () => {
    setAsk(null);
    setError(null);
  };

  const tabs: Tab[] = [
    { id: 'overview', label: 'Overview', panel: <Overview name={name} status={status} resolved={resolved} /> },
    { id: 'document', label: 'Document', panel: <DocumentView raw={raw} resolved={resolved} runtime /> },
  ];

  return (
    <>
      <Head name={name} state={stateOf(status, false)} template={template} runtime>
        {can.write && (
          <>
            <Button onClick={() => setAsk('kick')}>Kick publisher</Button>
            <Button variant="primary" onClick={() => setAsk('permanent')}>
              Make permanent
            </Button>
          </>
        )}
      </Head>
      <p className="page-note sd-runtime-note">
        Made by a publish and held in memory: it ends 30 s after its publisher leaves, and it has nothing to edit or
        delete.
      </p>
      <Tabs label={`${name} views`} tabs={tabs} />
      <ConfirmDialog
        open={ask === 'permanent'}
        title={`Make ${name} permanent?`}
        confirmLabel="Make permanent"
        busy={busy}
        onConfirm={() => void run('permanent')}
        onCancel={close}
      >
        <p>
          It is written to the config file with everything it runs now, so it no longer follows later changes to
          template <span className="mono">{template}</span>.
        </p>
        <p>From then on its publishers need a publish token.</p>
        {error !== null && <ErrorBanner error={error} />}
      </ConfirmDialog>
      <ConfirmDialog
        open={ask === 'kick'}
        title={`Kick the publisher of ${name}?`}
        confirmLabel="Kick publisher"
        danger
        busy={busy}
        onConfirm={() => void run('kick')}
        onCancel={close}
      >
        <p>Its publisher is cut off and held off for 60 s. The stream ends 30 s after its publisher leaves.</p>
        {error !== null && <ErrorBanner error={error} />}
      </ConfirmDialog>
    </>
  );
}
