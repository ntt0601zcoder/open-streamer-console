import { type QueryClient, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'wouter';
import { ApiError, api } from '../../../api/client';
import type { Stream } from '../../../api/queries';
import { useLeaveGuard } from '../../../app/leaveGuard';
import { useToast } from '../../../ui/Toasts';
import { OUTCOME_TEXT, saveStream } from '../actions';
import { sameDoc } from '../inherit';
import type { Against, JsonEdit, Pin, PutOutcome } from '../SaveFlow';
import { prettyJson } from '../SaveFlow';
import { type Draft, fromDoc, sameDraft, toDoc } from './draft';
import { parseDoc } from './sections/Advanced';

const seg = encodeURIComponent;
const is404 = (e: unknown) => e instanceof ApiError && e.status === 404;

/** A name the server already has: a configured stream, or a runtime one. */
export interface Taken {
  name: string;
  runtime: boolean;
}

/** Whether path answers 200; false for 404; anything else throws. */
async function exists(path: string): Promise<boolean> {
  try {
    await api(path);
    return true;
  } catch (err) {
    if (is404(err)) return false;
    throw err;
  }
}

/**
 * Whether name is free (R-CN13, open question 4): GET /streams/{n} and its
 * /status must both be 404, so a configured name and a runtime one are
 * told apart. Run at the first press of Create stream and again at the
 * second. Two editors creating one name at once can still replace each
 * other: the accepted cost of open question 4.
 */
export async function probeName(name: string): Promise<Taken | null> {
  if (await exists(`/api/v1/streams/${seg(name)}`)) return { name, runtime: false };
  if (await exists(`/api/v1/streams/${seg(name)}/status`)) return { name, runtime: true };
  return null;
}

/** The PUT that creates a stream: no If-Match. */
export function createStream(name: string, doc: Stream, client?: QueryClient) {
  return saveStream(name, doc, undefined, client);
}

/** The new stream's state, as useStreamEditor's for an edit: the draft, the JSON, the PUT. */
export interface NewStream {
  draft: Draft;
  pin: Pin;
  surface: 'form' | 'json';
  json: JsonEdit | null;
  dirty: boolean;
  busy: boolean;
  error: unknown;
  setError(e: unknown): void;
  setDraft(d: Draft): void;
  setJsonText(t: string): void;
  toJson(): void;
  toForm(doc: Stream): void;
  discard(): void;
  put(doc: Stream, at: Against): Promise<PutOutcome>;
}

const NO_PIN: Pin = { base: {}, etag: '' };

/**
 * A new stream's draft and its create (#/new-stream). Its first draft is
 * initial (a prefilled ?input= included, so a prefilled page is not
 * dirty). A dirty page asks before leaving, with no rescue: nothing exists
 * to come back to. A create that succeeds does not ask: created is set
 * first, and the page navigates once the guard has gone.
 */
export function useNewStream(initial: Draft): NewStream {
  const toast = useToast();
  const client = useQueryClient();
  const [, navigate] = useLocation();
  const [draft, setDraft] = useState(initial);
  const [json, setJson] = useState<JsonEdit | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [created, setCreated] = useState<string | null>(null);
  const alive = useRef(true);
  useEffect(
    () => () => {
      alive.current = false;
    },
    [],
  );
  const firstDoc = useMemo(() => toDoc(initial, {}), [initial]);
  const parsed = json === null ? null : parseDoc(json.text);
  const dirty =
    json === null
      ? !sameDraft(draft, initial, {})
      : parsed === null || 'error' in parsed || !sameDoc(parsed.doc, firstDoc);

  useLeaveGuard({
    key: 'stream:new',
    dirty: dirty && created === null,
    ask: () => ({ title: 'Leave without saving?', body: 'This new stream is not created yet.' }),
  });

  useEffect(() => {
    if (created !== null) navigate(`/streams/${seg(created)}`);
  }, [created, navigate]);

  const put = useCallback(
    async (doc: Stream): Promise<PutOutcome> => {
      const name = doc.name ?? '';
      setBusy(true);
      setError(null);
      try {
        const { applied } = await createStream(name, doc, client);
        if (!alive.current) return { kind: 'saved' };
        toast({ text: OUTCOME_TEXT[applied] });
        setCreated(name);
        return { kind: 'saved' };
      } catch (err) {
        if (!alive.current) return { kind: 'failed' };
        if (err instanceof ApiError && err.status === 422) return { kind: 'invalid', error: err };
        setError(err);
        return { kind: 'failed' };
      } finally {
        if (alive.current) setBusy(false);
      }
    },
    [client, toast],
  );

  return {
    draft,
    pin: NO_PIN,
    surface: json === null ? 'form' : 'json',
    json,
    dirty,
    busy,
    error,
    setError,
    setDraft,
    setJsonText: (text) => setJson((j) => (j === null ? j : { ...j, text })),
    toJson: () => setJson({ text: prettyJson(toDoc(draft, {})), ...NO_PIN }),
    toForm: (doc) => {
      setDraft(fromDoc(doc));
      setJson(null);
    },
    discard: () => {
      setDraft(initial);
      setJson(null);
      setError(null);
    },
    put,
  };
}
