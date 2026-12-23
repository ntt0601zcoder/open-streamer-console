import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, api } from '../../api/client';
import type { Stream } from '../../api/queries';
import { dropRescue, peekRescue, useLeaveGuard } from '../../app/leaveGuard';
import { ConfirmDialog } from '../../ui/ConfirmDialog';
import { useAnnounce, useToast } from '../../ui/Toasts';
import { outcomeText, refreshStream, reloadFromDisk, saveStream } from './actions';
import { ConflictDialog } from './ConflictDialog';
import { type Draft, fromDoc, sameDraft, toDoc, withNewIds } from './editor/draft';
import { knownUrls } from './editor/review';
import { parseDoc } from './editor/sections/Advanced';
import { changedKeys, sameDoc } from './inherit';

/** What a save is judged against: the stored record, its ETag and its resolved document. */
export interface Against {
  base: Stream;
  etag: string | undefined;
  resolved: Stream | undefined;
}

/** A pin: the stored record an edit was begun on, and its ETag, which If-Match sends. */
export interface Pin {
  base: Stream;
  etag: string | undefined;
}

export type Step =
  | { kind: 'idle' }
  | { kind: 'conflict'; mine: Stream; stored: Stream; etag: string | undefined }
  | { kind: 'reload' };

/** What a PUT came to, for the model: placed 422 errors go on the controls. */
export type PutOutcome =
  | { kind: 'saved' }
  | { kind: 'conflict' }
  | { kind: 'invalid'; error: ApiError }
  | { kind: 'failed' };

interface Edit extends Pin {
  draft: Draft;
}

/** The JSON surface: its text and the pin it was written against. */
export interface JsonEdit extends Pin {
  text: string;
}

/** What the leave guard keeps when the session ends: the pin of the surface in use. */
interface Rescue extends Pin {
  draft: Draft;
  surface: 'form' | 'json';
  jsonText: string;
}

/** The document as Advanced (JSON) shows it. */
export const prettyJson = (s: Stream) => `${JSON.stringify(s, null, 2)}\n`;

export interface StreamEditor {
  draft: Draft;
  /** The pin of the surface in use: what the checks judge against and If-Match sends. */
  pin: Pin;
  surface: 'form' | 'json';
  json: JsonEdit | null;
  dirty: boolean;
  /** The edit came back after the session ended and the user signed in again. */
  restored: boolean;
  /** The stored record changed after this edit began: a save will meet a 412. */
  behind: boolean;
  busy: boolean;
  error: unknown;
  step: Step;
  setDraft(d: Draft): void;
  setJsonText(t: string): void;
  /** Switches to JSON with the form's pin; the text is the document a save would send. */
  toJson(): void;
  /** Back to the form with the JSON pin and the parsed document. */
  toForm(doc: Stream): void;
  discard(): void;
  setStep(s: Step): void;
  setError(e: unknown): void;
  put(doc: Stream, at: Against): Promise<PutOutcome>;
  /** For the dialogs. */
  internals: {
    overwrite(): Promise<void>;
    reload(): Promise<void>;
    discardConflict(): void;
    conflictError: unknown;
    known: ReadonlySet<string>;
  };
}

const streamPath = (name: string) => `/api/v1/streams/${encodeURIComponent(name)}`;

/**
 * One stream's edit (R-CN13): the local draft and the pin it was begun
 * on, the JSON surface with its own pin, the leave guard and its rescue,
 * and the requests: If-Match, the 412 merge, the 409 config_changed with
 * Reload from disk. While the draft equals its base it follows the stored
 * record, so a refresh never leaves a clean form on an old ETag; a clean
 * JSON text follows it too. onOverwrite runs after "Overwrite with mine"
 * has moved the pin onto the fresh record, so the model can show the
 * review again against it.
 */
export function useStreamEditor(
  name: string,
  raw: Stream,
  etag: string | undefined,
  resolved: Stream,
  onOverwrite?: (mine: Stream, at: Against) => void,
): StreamEditor {
  const toast = useToast();
  const announce = useAnnounce();
  const client = useQueryClient();
  const rescueKey = `stream:${name}`;
  // Edits kept by the leave guard when the session ended come back on their own pin.
  const [kept] = useState(() => {
    const r = peekRescue<Rescue>(rescueKey);
    return r === undefined ? undefined : { ...r, draft: withNewIds(r.draft) };
  });
  const [edit, setEdit] = useState<Edit | null>(kept ?? null);
  const [json, setJson] = useState<JsonEdit | null>(
    kept?.surface === 'json' ? { text: kept.jsonText, base: kept.base, etag: kept.etag } : null,
  );
  useEffect(() => {
    if (kept !== undefined) dropRescue(rescueKey);
  }, [kept, rescueKey]);
  const [step, setStep] = useState<Step>({ kind: 'idle' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [conflictError, setConflictError] = useState<unknown>(null);
  const alive = useRef(true);
  useEffect(
    () => () => {
      alive.current = false;
    },
    [],
  );

  const clean = useMemo(() => fromDoc(raw), [raw]);
  const editDoc = edit === null ? null : edit.base;
  const editBase = useMemo(() => (editDoc === null ? null : fromDoc(editDoc)), [editDoc]);
  const formDirty = edit !== null && editBase !== null && !sameDraft(edit.draft, editBase, edit.base);
  const current: Edit = formDirty && edit !== null ? edit : { base: raw, etag, draft: clean };
  const parsed = json === null ? null : parseDoc(json.text);
  const jsonDirty = json !== null && (parsed === null || 'error' in parsed || !sameDoc(parsed.doc, json.base));
  const surface = json === null ? 'form' : 'json';
  const dirty = surface === 'json' ? jsonDirty : formDirty;
  const pin: Pin = json ?? current;

  // A clean JSON text follows the stored record; a dirty one keeps its pin.
  useEffect(() => {
    setJson((j) => {
      if (j === null || j.etag === etag) return j;
      const p = parseDoc(j.text);
      if ('error' in p || !sameDoc(p.doc, j.base)) return j;
      return { text: prettyJson(raw), base: raw, etag };
    });
  }, [etag, raw]);

  // The review only opens on a draft that differs from its pin (an unchanged one is "Nothing to save."),
  // so dirty covers it: the guard asks while the review shows too.
  useLeaveGuard({
    key: rescueKey,
    dirty,
    ask: () => ({ title: 'Leave without saving?', body: `Your edits to ${name} are not saved.` }),
    rescue: () =>
      dirty
        ? ({
            base: pin.base,
            etag: pin.etag,
            draft: current.draft,
            surface,
            jsonText: json?.text ?? '',
          } satisfies Rescue)
        : undefined,
  });
  const stepRef = useRef(step);
  stepRef.current = step;

  const setDraft = useCallback(
    (draft: Draft) => {
      setEdit((e) => {
        if (e !== null && !sameDraft(e.draft, fromDoc(e.base), e.base)) return { ...e, draft };
        return { base: raw, etag, draft };
      });
    },
    [raw, etag],
  );

  const setJsonText = useCallback((text: string) => setJson((j) => (j === null ? j : { ...j, text })), []);

  const toJson = () => {
    setJson({ text: prettyJson(toDoc(current.draft, current.base)), base: current.base, etag: current.etag });
  };

  const toForm = (doc: Stream) => {
    if (json === null) return;
    setEdit({ base: json.base, etag: json.etag, draft: fromDoc(doc) });
    setJson(null);
  };

  const resetAll = () => {
    setEdit(null);
    setJson(null);
    setError(null);
  };

  const put = useCallback(
    async (doc: Stream, at: Against): Promise<PutOutcome> => {
      setBusy(true);
      setError(null);
      setConflictError(null);
      try {
        const { applied } = await saveStream(name, doc, at.etag, client);
        if (!alive.current) return { kind: 'saved' };
        toast({ text: outcomeText(applied, at.base, doc) });
        setEdit(null);
        setJson(null);
        setStep({ kind: 'idle' });
        return { kind: 'saved' };
      } catch (err) {
        if (!alive.current) return { kind: 'failed' };
        if (err instanceof ApiError && err.status === 412) {
          try {
            const fresh = await api<Stream>(streamPath(name));
            if (!alive.current) return { kind: 'failed' };
            setStep({ kind: 'conflict', mine: doc, stored: fresh.data, etag: fresh.etag });
            return { kind: 'conflict' };
          } catch (e2) {
            if (alive.current) {
              setStep({ kind: 'idle' });
              setError(e2);
            }
            return { kind: 'failed' };
          }
        }
        // A refusal while the merge view is open stays in it.
        if (stepRef.current.kind === 'conflict') {
          setConflictError(err);
          return { kind: 'failed' };
        }
        setStep({ kind: 'idle' });
        if (err instanceof ApiError && err.status === 422) return { kind: 'invalid', error: err };
        setError(err);
        return { kind: 'failed' };
      } finally {
        if (alive.current) setBusy(false);
      }
    },
    [name, toast, client],
  );

  /**
   * "Overwrite with mine" after a 412: a fresh /resolved is read, the pin
   * moves onto the fresh stored record (the rows and their ids are kept),
   * and the model shows the review again against it.
   */
  const overwrite = async () => {
    const s = stepRef.current;
    if (s.kind !== 'conflict') return;
    setBusy(true);
    setConflictError(null);
    try {
      const fresh = await api<Stream>(`${streamPath(name)}/resolved`);
      if (!alive.current) return;
      void refreshStream(name, client);
      if (json !== null) setJson({ ...json, base: s.stored, etag: s.etag });
      else setEdit({ base: s.stored, etag: s.etag, draft: current.draft });
      setError(null);
      setStep({ kind: 'idle' });
      onOverwrite?.(s.mine, { base: s.stored, etag: s.etag, resolved: fresh.data });
    } catch (err) {
      if (alive.current) setConflictError(err);
    } finally {
      if (alive.current) setBusy(false);
    }
  };

  const discardConflict = () => {
    resetAll();
    setStep({ kind: 'idle' });
    void refreshStream(name, client);
    announce('Your edit was discarded. The stored document is loaded.');
  };

  const reload = async () => {
    setBusy(true);
    try {
      await reloadFromDisk(name, client);
      if (!alive.current) return;
      resetAll();
      setStep({ kind: 'idle' });
      toast({ text: 'Reloaded the config from disk' });
    } catch (err) {
      if (!alive.current) return;
      setStep({ kind: 'idle' });
      setError(err);
    } finally {
      if (alive.current) setBusy(false);
    }
  };

  const known = useMemo(
    () => knownUrls(raw, resolved, pin.base, step.kind === 'conflict' ? step.stored : null),
    [raw, resolved, pin.base, step],
  );

  return {
    draft: current.draft,
    pin,
    surface,
    json,
    dirty,
    restored: kept !== undefined && dirty,
    behind: (surface === 'json' || formDirty) && etag !== pin.etag,
    busy,
    error,
    step,
    setDraft,
    setJsonText,
    toJson,
    toForm,
    discard: resetAll,
    setStep,
    setError,
    put,
    internals: { overwrite, reload, discardConflict, conflictError, known },
  };
}

/** The save flow's dialogs: the merge view and the reload. */
export function EditorDialogs({ ed, current }: { ed: StreamEditor; current: Stream }) {
  const { step, internals: x, busy } = ed;
  const cancel = () => ed.setStep({ kind: 'idle' });

  if (step.kind === 'conflict')
    return (
      <ConflictDialog
        stored={step.stored}
        mine={step.mine}
        known={x.known}
        busy={busy}
        error={x.conflictError}
        onOverwrite={() => void x.overwrite()}
        onDiscard={x.discardConflict}
        onCancel={cancel}
      />
    );

  if (step.kind === 'reload') {
    const lost = changedKeys(ed.pin.base, current);
    return (
      <ConfirmDialog
        open
        title="Reload the config from disk?"
        confirmLabel="Reload from disk"
        danger
        busy={busy}
        onConfirm={() => void x.reload()}
        onCancel={cancel}
      >
        <p>The server reads the config file again and applies it, as the file says.</p>
        <p>
          {lost.length === 0
            ? 'You have no unsaved edit here.'
            : `Your unsaved edits to ${lost.join(', ')} are lost. Copy them first if you need them.`}
        </p>
      </ConfirmDialog>
    );
  }
  return null;
}
