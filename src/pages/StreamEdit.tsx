import { lazy, type ReactNode, Suspense } from 'react';
import { Link } from 'wouter';
import { ApiError } from '../api/client';
import { useResolved, useStatus, useStream } from '../api/queries';
import { StreamGone } from '../features/streams/StreamGone';
import { Button } from '../ui/Button';
import { ErrorBanner } from '../ui/ErrorBanner';
import { Icon } from '../ui/icons';
import { PageHeader } from '../ui/PageHeader';

// The editor loads lazily (R-CN14's budget): only a page that edits a stream fetches it.
const EditEditor = lazy(() => import('../features/streams/editor/Editors').then((m) => ({ default: m.EditEditor })));

const is404 = (e: unknown) => e instanceof ApiError && e.status === 404;

/** The way back to the stream's page, as the header's pretitle. */
function Back({ name }: { name: string }) {
  return (
    <Link href={`/streams/${encodeURIComponent(name)}`} className="pretitle-link">
      <span className="font-monospace">{name}</span>
    </Link>
  );
}

/**
 * Editing one stream (#/streams/<name>/edit, editors): the editor page
 * (Task 8b) once the record and /resolved are read. A runtime stream has
 * nothing to edit; a name with no stream says so as the stream page does.
 */
export function StreamEdit({ name }: { name: string }) {
  const raw = useStream(name);
  const resolved = useResolved(name);
  const status = useStatus(name);

  const runtime = is404(raw.error) && status.data?.runtime === true;
  const gone = is404(raw.error) && (is404(status.error) || (status.data !== undefined && status.data.runtime !== true));
  const error = (!is404(raw.error) && raw.error) || (!is404(resolved.error) && resolved.error) || null;

  const retry = () => {
    void raw.refetch();
    void resolved.refetch();
  };
  const reading = (
    <p className="text-secondary" aria-busy="true">
      Reading the stream…
    </p>
  );
  // Once read, the editor stays while a later read fails: the draft is the user's work, and a failing
  // background read must not take it away. The failure shows beside the editor, which keeps what it read.
  if (raw.data !== undefined && resolved.data !== undefined && !gone && !runtime)
    return (
      <Suspense fallback={<Shell name={name}>{reading}</Shell>}>
        <EditEditor
          key={name}
          name={name}
          raw={raw.data.data}
          etag={raw.data.etag}
          resolved={resolved.data}
          banner={error === null ? undefined : <ReadAgainFailed onRetry={retry} />}
        />
      </Suspense>
    );

  let body: ReactNode;
  if (gone) body = <StreamGone name={name} />;
  else if (runtime)
    body = (
      <p className="text-secondary">
        A runtime stream has nothing to edit. Make it permanent on its page first.{' '}
        <Link href={`/streams/${encodeURIComponent(name)}`}>{`Open ${name}`}</Link>
      </p>
    );
  else if (error !== null) body = <ErrorBanner error={error} onRetry={retry} />;
  else body = reading;

  return <Shell name={name}>{body}</Shell>;
}

/**
 * A read that failed after the editor opened: it blocks nothing. The
 * editor keeps the record it read, so a Save still checks and sends
 * against that version (a newer one meets the 412 merge).
 */
function ReadAgainFailed({ onRetry }: { onRetry(): void }) {
  return (
    <div className="banner editor-read-failed" data-tone="warn" role="status">
      <Icon name="warn" />
      <p className="banner-body">
        The stream could not be read again. Your edits are kept, and Save checks them against the version you opened.
      </p>
      <Button variant="secondary" onClick={onRetry}>
        Retry
      </Button>
    </div>
  );
}

/** The page's header over what shows before the editor can. */
function Shell({ name, children }: { name: string; children: ReactNode }) {
  return (
    <section className="os-page sd-editor">
      <PageHeader pretitle={<Back name={name} />} title={`Edit ${name}`} />
      {children}
    </section>
  );
}
