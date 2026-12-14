import { type ReactNode, useState } from 'react';
import { Link } from 'wouter';
import { ApiError } from '../api/client';
import { type Stream, useResolved, useStatus, useStream } from '../api/queries';
import { JsonTab } from '../features/streams/JsonTab';
import { EditorBar, EditorDialogs, useStreamEditor } from '../features/streams/SaveFlow';
import { StreamForm } from '../features/streams/StreamForm';
import { StreamGone } from '../features/streams/StreamGone';
import { Card } from '../ui/Card';
import { ErrorBanner } from '../ui/ErrorBanner';
import { PageHeader } from '../ui/PageHeader';

const is404 = (e: unknown) => e instanceof ApiError && e.status === 404;

const JSON_BLOCKED = 'The JSON has an error: fix it, or undo it, before saving.';

/** The way back to the stream's page, as the header's pretitle. */
function Back({ name }: { name: string }) {
  return (
    <Link href={`/streams/${encodeURIComponent(name)}`} className="pretitle-link">
      Stream <span className="font-monospace">{name}</span>
    </Link>
  );
}

/**
 * Editing one stream (#/streams/<name>/edit, editors): the form and the
 * whole document as JSON, one draft between them, with one save bar.
 * A provisional page: Task 8b of the Tabler plan replaces it with the
 * full editor. A runtime stream has nothing to edit; a name with no stream
 * says so as the stream page does.
 */
export function StreamEdit({ name }: { name: string }) {
  const raw = useStream(name);
  const resolved = useResolved(name);
  const status = useStatus(name);

  const runtime = is404(raw.error) && status.data?.runtime === true;
  const gone = is404(raw.error) && (is404(status.error) || (status.data !== undefined && status.data.runtime !== true));
  const error = (!is404(raw.error) && raw.error) || (!is404(resolved.error) && resolved.error) || null;

  let body: ReactNode;
  if (gone) body = <StreamGone name={name} />;
  else if (runtime)
    body = (
      <p className="page-note">
        A runtime stream has nothing to edit. Make it permanent on its page first.{' '}
        <Link href={`/streams/${encodeURIComponent(name)}`}>{`Open ${name}`}</Link>
      </p>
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
  else if (raw.data !== undefined && resolved.data !== undefined)
    body = <Editor key={name} name={name} raw={raw.data.data} etag={raw.data.etag} resolved={resolved.data} />;
  else
    body = (
      <p className="page-note" aria-busy="true">
        Reading the stream…
      </p>
    );

  return (
    <section className="os-page sd-editor">
      <PageHeader pretitle={<Back name={name} />} title={`Edit ${name}`} />
      {body}
    </section>
  );
}

function Editor({
  name,
  raw,
  etag,
  resolved,
}: {
  name: string;
  raw: Stream;
  etag: string | undefined;
  resolved: Stream;
}) {
  const ed = useStreamEditor(name, raw, etag, resolved);
  const [jsonError, setJsonError] = useState<string | null>(null);
  return (
    <>
      <p className="editor-status" role="status">
        {ed.dirty ? 'Unsaved changes' : 'No unsaved changes'}
      </p>
      <div className="row row-cards">
        <div className="col-12">
          <Card title="Settings" className="sd-form-card">
            <StreamForm draft={ed.doc} onChange={ed.setDoc} raw={ed.base} resolved={resolved} errors={ed.fieldErrors} />
          </Card>
        </div>
        <div className="col-12">
          <Card title="JSON" className="sd-json-card">
            <JsonTab ed={ed} onParseError={setJsonError} />
          </Card>
        </div>
      </div>
      <div className="card editor-dock">
        <EditorBar ed={ed} onSave={() => ed.save(ed.doc)} blocked={jsonError === null ? undefined : JSON_BLOCKED} />
      </div>
      <EditorDialogs ed={ed} />
    </>
  );
}
