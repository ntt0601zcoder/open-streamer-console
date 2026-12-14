import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useSearch } from 'wouter';
import { ApiError, api } from '../api/client';
import type { Stream } from '../api/queries';
import { errorsByField, NAME_RULE, OUTCOME_TEXT, saveStream, validName } from '../features/streams/actions';
import { formFields, StreamForm } from '../features/streams/StreamForm';
import { Button } from '../ui/Button';
import { ErrorBanner } from '../ui/ErrorBanner';
import { useToast } from '../ui/Toasts';

const seg = encodeURIComponent;
const is404 = (e: unknown) => e instanceof ApiError && e.status === 404;

/** The document to send: the draft without input rows that hold no URL. */
export function cleanNew(d: Stream): Stream {
  const out: Stream = { ...d };
  const inputs = (d.inputs ?? []).filter((i) => i.url.trim() !== '');
  if (inputs.length > 0) out.inputs = inputs;
  else delete out.inputs;
  return out;
}

/**
 * A new stream (R-CN13, open question 4): the name is checked against
 * spec.ValidName before any request; then GET /streams/{n} and its
 * /status must both be 404, so a configured name and a runtime one are
 * told apart, and only then a PUT without If-Match creates it. Two
 * editors creating one name at once can still replace each other: the
 * accepted cost of open question 4. ?input=<url> prefills the first input.
 */
export function StreamNew() {
  const toast = useToast();
  const client = useQueryClient();
  const search = useSearch();
  const [, navigate] = useLocation();
  const [draft, setDraft] = useState<Stream>(() => {
    const input = new URLSearchParams(search).get('input');
    return input !== null && input !== '' ? { name: '', inputs: [{ url: input }] } : { name: '' };
  });
  const [nameError, setNameError] = useState<string>();
  const [taken, setTaken] = useState<{ name: string; runtime: boolean } | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const alive = useRef(true);
  useEffect(
    () => () => {
      alive.current = false;
    },
    [],
  );

  // The prefill is read once; the query leaves the address so it does not follow to other pages.
  // biome-ignore lint/correctness/useExhaustiveDependencies: on mount only.
  useEffect(() => {
    if (new URLSearchParams(search).has('input')) navigate('/new-stream', { replace: true });
  }, []);

  const change = (d: Stream) => {
    setDraft(d);
    setNameError(undefined);
    setTaken(null);
  };

  const create = async () => {
    const name = draft.name ?? '';
    setError(null);
    setFieldErrors({});
    setTaken(null);
    if (!validName(name)) {
      setNameError(name === '' ? 'Give the stream a name.' : NAME_RULE);
      return;
    }
    setBusy(true);
    try {
      const exists = await probe(`/api/v1/streams/${seg(name)}`);
      if (!alive.current) return;
      if (exists) {
        setTaken({ name, runtime: false });
        return;
      }
      const running = await probe(`/api/v1/streams/${seg(name)}/status`);
      if (!alive.current) return;
      if (running) {
        setTaken({ name, runtime: true });
        return;
      }
      const doc = cleanNew(draft);
      const { applied } = await saveStream(name, doc, undefined, client);
      if (!alive.current) return;
      toast({ text: OUTCOME_TEXT[applied] });
      navigate(`/streams/${seg(name)}`);
    } catch (err) {
      if (!alive.current) return;
      if (err instanceof ApiError && err.status === 422)
        setFieldErrors(errorsByField(err.details, formFields(cleanNew(draft))));
      setError(err);
    } finally {
      if (alive.current) setBusy(false);
    }
  };

  return (
    <section className="os-page sd">
      <h1>New stream</h1>
      <p className="page-note sd-intro">
        Name it, give it an input and turn on its outputs. With a template, every unit you leave alone comes from the
        template.
      </p>
      <StreamForm draft={draft} onChange={change} isNew errors={fieldErrors} {...(nameError ? { nameError } : {})} />
      <div className="editor-bar">
        {taken !== null && (
          <div className="banner" data-tone="error" role="alert">
            <div className="banner-body">
              <p>
                {taken.runtime
                  ? `A runtime stream named ${taken.name} is running: use Make permanent on it.`
                  : `A stream named ${taken.name} exists.`}
              </p>
              <p>
                <Link href={`/streams/${seg(taken.name)}`}>Open {taken.name}</Link>
              </p>
            </div>
          </div>
        )}
        {error !== null && <ErrorBanner error={error} />}
        <div className="editor-actions">
          <Button variant="primary" busy={busy} onClick={() => void create()}>
            Create stream
          </Button>
          <Link href="/streams" className="btn btn-ghost-secondary btn--quiet">
            Cancel
          </Link>
        </div>
      </div>
    </section>
  );
}

/** Whether path answers 200; false for 404; anything else throws. */
async function probe(path: string): Promise<boolean> {
  try {
    await api(path);
    return true;
  } catch (err) {
    if (is404(err)) return false;
    throw err;
  }
}
