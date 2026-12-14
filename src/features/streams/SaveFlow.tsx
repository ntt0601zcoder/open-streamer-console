import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, api } from '../../api/client';
import type { Stream } from '../../api/queries';
import { dropRescue, peekRescue, useLeaveGuard } from '../../app/leaveGuard';
import type { Unit } from '../../lib/x13';
import { Button } from '../../ui/Button';
import { ConfirmDialog } from '../../ui/ConfirmDialog';
import { Dialog } from '../../ui/Dialog';
import { ErrorBanner } from '../../ui/ErrorBanner';
import { Icon } from '../../ui/icons';
import { useAnnounce, useToast } from '../../ui/Toasts';
import { errorsByField, OUTCOME_TEXT, refreshStream, reloadFromDisk, saveStream } from './actions';
import { ConflictDialog } from './ConflictDialog';
import { changedKeys, planSave, protectionLost, sameDoc, setUnit, stopInheritingText } from './inherit';
import { formFields } from './StreamForm';

/** What a save is judged against: the stored record, its ETag and its resolved document. */
interface Against {
  base: Stream;
  etag: string | undefined;
  resolved: Stream;
}

type Step =
  | { kind: 'idle' }
  | { kind: 'template'; doc: Stream; lines: string[]; at: Against }
  | { kind: 'inherit'; doc: Stream; units: Unit[]; template: string; at: Against }
  | { kind: 'conflict'; mine: Stream; stored: Stream; etag: string | undefined }
  | { kind: 'reload' };

interface Edit {
  /** The raw record the edit started from, and its ETag: what If-Match sends. */
  base: Stream;
  etag: string | undefined;
  doc: Stream;
}

export interface StreamEditor {
  doc: Stream;
  base: Stream;
  /** The ETag of base: what a save sends as If-Match. */
  etag: string | undefined;
  dirty: boolean;
  /** The edit came back after the session ended and the user signed in again. */
  restored: boolean;
  /** The stored record changed after this edit began: a save will meet a 412. */
  behind: boolean;
  busy: boolean;
  setDoc(doc: Stream): void;
  discard(): void;
  save(doc: Stream): void;
  error: unknown;
  refusal: string | null;
  fieldErrors: Record<string, string>;
  step: Step;
  /** For the dialogs. */
  internals: {
    setStep(s: Step): void;
    put(doc: Stream, etag: string | undefined): Promise<void>;
    finishInherit(doc: Stream, units: Unit[]): void;
    overwrite(): Promise<void>;
    reload(): Promise<void>;
    discardConflict(): void;
    conflictError: unknown;
  };
}

const streamPath = (name: string) => `/api/v1/streams/${encodeURIComponent(name)}`;

/**
 * One stream's edit, shared by the form and the JSON tab: the draft, the
 * ETag it started from, and the save flow with every check and confirm
 * of R-CN13 (planSave), then If-Match, 412, 409 config_changed and 422.
 * While the draft equals its base it follows the stored record, so a
 * refresh never leaves a clean form on an old ETag.
 */
export function useStreamEditor(name: string, raw: Stream, etag: string | undefined, resolved: Stream): StreamEditor {
  const toast = useToast();
  const announce = useAnnounce();
  const client = useQueryClient();
  // Edits kept by the leave guard when the session ended come back on their own base and ETag.
  const rescueKey = `stream:${name}`;
  const [kept] = useState(() => peekRescue<Edit>(rescueKey));
  const [edit, setEdit] = useState<Edit | null>(kept ?? null);
  useEffect(() => {
    if (kept !== undefined) dropRescue(rescueKey);
  }, [kept, rescueKey]);
  const [step, setStep] = useState<Step>({ kind: 'idle' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [conflictError, setConflictError] = useState<unknown>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const alive = useRef(true);
  useEffect(
    () => () => {
      alive.current = false;
    },
    [],
  );

  const current: Edit = edit !== null && !sameDoc(edit.doc, edit.base) ? edit : { base: raw, etag, doc: raw };
  const pinned = current === edit;
  const dirty = !sameDoc(current.doc, current.base);
  useLeaveGuard({
    key: rescueKey,
    dirty,
    ask: () => ({ title: 'Leave without saving?', body: `Your edits to ${name} are not saved.` }),
    rescue: () => (dirty ? current : undefined),
  });
  const stepRef = useRef(step);
  stepRef.current = step;

  const setDoc = useCallback(
    (doc: Stream) => {
      setRefusal(null);
      setEdit((e) => (e !== null && !sameDoc(e.doc, e.base) ? { ...e, doc } : { base: raw, etag, doc }));
    },
    [raw, etag],
  );

  const clearErrors = () => {
    setError(null);
    setRefusal(null);
    setFieldErrors({});
  };

  const put = useCallback(
    async (doc: Stream, ifMatch: string | undefined) => {
      setBusy(true);
      setError(null);
      setConflictError(null);
      setFieldErrors({});
      try {
        const { applied } = await saveStream(name, doc, ifMatch, client);
        if (!alive.current) return;
        toast({ text: OUTCOME_TEXT[applied] });
        setEdit(null);
        setStep({ kind: 'idle' });
      } catch (err) {
        if (!alive.current) return;
        if (err instanceof ApiError && err.status === 412) {
          try {
            const fresh = await api<Stream>(streamPath(name));
            if (!alive.current) return;
            setStep({ kind: 'conflict', mine: doc, stored: fresh.data, etag: fresh.etag });
          } catch (e2) {
            if (alive.current) {
              setStep({ kind: 'idle' });
              setError(e2);
            }
          }
          return;
        }
        if (err instanceof ApiError && err.status === 422) setFieldErrors(errorsByField(err.details, formFields(doc)));
        // A refusal while the merge view is open stays in it.
        if (stepRef.current.kind === 'conflict') setConflictError(err);
        else {
          setError(err);
          setStep({ kind: 'idle' });
        }
      } finally {
        if (alive.current) setBusy(false);
      }
    },
    [name, toast, client],
  );

  const finishInherit = (doc: Stream, units: Unit[]) => {
    const s = stepRef.current;
    if (s.kind !== 'inherit') return;
    if (units.length > 0) {
      setStep({ ...s, doc, units });
      return;
    }
    setEdit({ base: s.at.base, etag: s.at.etag, doc });
    if (sameDoc(doc, s.at.base)) {
      setStep({ kind: 'idle' });
      announce('Nothing to save: every unit keeps inheriting.');
      return;
    }
    void put(doc, s.at.etag);
  };

  /**
   * Every save's checks (R-CN13, N-5, R3-4, R4-6) against at: the record
   * loaded with the page, or after a 412 the fresh stored record and its
   * fresh /resolved, so Overwrite asks exactly what a first save asks.
   */
  const judge = (doc: Stream, at: Against) => {
    if (sameDoc(doc, at.base)) {
      setStep({ kind: 'idle' });
      announce('Nothing to save.');
      return;
    }
    const plan = planSave(at.base, at.resolved, doc);
    switch (plan.kind) {
      case 'refuse':
        setStep({ kind: 'idle' });
        setRefusal(plan.message);
        return;
      case 'template':
        setStep({ kind: 'template', doc: plan.doc, lines: plan.lines, at });
        return;
      case 'inherit':
        setStep({ kind: 'inherit', doc: plan.doc, units: plan.units, template: plan.template, at });
        return;
      case 'save':
        void put(plan.doc, at.etag);
        return;
    }
  };

  const save = (doc: Stream) => {
    clearErrors();
    judge(doc, { base: current.base, etag: current.etag, resolved });
  };

  /**
   * "Overwrite with mine" after a 412: the draft is judged again against
   * the fresh stored record and a fresh /resolved (its template may have
   * changed), and the edit moves onto that record and its ETag.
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
      setEdit({ base: s.stored, etag: s.etag, doc: s.mine });
      clearErrors();
      judge(s.mine, { base: s.stored, etag: s.etag, resolved: fresh.data });
    } catch (err) {
      if (alive.current) setConflictError(err);
    } finally {
      if (alive.current) setBusy(false);
    }
  };

  const discard = () => {
    setEdit(null);
    clearErrors();
  };

  const discardConflict = () => {
    setEdit(null);
    setStep({ kind: 'idle' });
    clearErrors();
    void refreshStream(name, client);
    announce('Your edit was discarded. The stored document is loaded.');
  };

  const reload = async () => {
    setBusy(true);
    try {
      await reloadFromDisk(name, client);
      if (!alive.current) return;
      setEdit(null);
      clearErrors();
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

  return {
    doc: current.doc,
    base: current.base,
    etag: current.etag,
    dirty,
    restored: kept !== undefined && dirty,
    behind: pinned && etag !== current.etag,
    busy,
    setDoc,
    discard,
    save,
    error,
    refusal,
    fieldErrors,
    step,
    internals: { setStep, put, finishInherit, overwrite, reload, discardConflict, conflictError },
  };
}

/** The save flow's dialogs: the template confirm, each unit's stop-inheriting confirm, the merge view, the reload. */
export function EditorDialogs({ ed }: { ed: StreamEditor }) {
  const { step, internals: x, busy } = ed;
  const cancel = () => x.setStep({ kind: 'idle' });

  if (step.kind === 'template')
    return (
      <ConfirmDialog
        open
        title="Change the template?"
        confirmLabel="Change template"
        busy={busy}
        onConfirm={() => void x.put(step.doc, step.at.etag)}
        onCancel={cancel}
      >
        {step.lines.map((l) => (
          <p key={l}>{l}</p>
        ))}
      </ConfirmDialog>
    );

  if (step.kind === 'inherit') {
    const unit = step.units[0] as Unit;
    const rest = step.units.slice(1);
    const lost = unit === 'outputs' ? protectionLost(step.at.resolved, step.doc) : [];
    return (
      <Dialog
        open
        title={`Stop inheriting ${unit}?`}
        onClose={cancel}
        footer={
          <>
            <Button variant="quiet" onClick={cancel}>
              Cancel
            </Button>
            <Button onClick={() => x.finishInherit(setUnit(step.doc, unit, undefined), rest)}>
              {`Keep inheriting ${unit}`}
            </Button>
            <Button variant="primary" busy={busy} onClick={() => x.finishInherit(step.doc, rest)}>
              Save
            </Button>
          </>
        }
      >
        <p>{stopInheritingText(unit, step.template)}</p>
        <p className="page-note">
          Its whole unit is written into this stream, and later changes to the template’s {unit} no longer reach it.
        </p>
        {lost.map((l) => (
          <p className="confirm-warn" key={l}>
            <Icon name="warn" size={16} />
            {l}
          </p>
        ))}
      </Dialog>
    );
  }

  if (step.kind === 'conflict')
    return (
      <ConflictDialog
        stored={step.stored}
        mine={step.mine}
        busy={busy}
        error={x.conflictError}
        onOverwrite={() => void x.overwrite()}
        onDiscard={x.discardConflict}
        onCancel={cancel}
      />
    );

  if (step.kind === 'reload') {
    const lost = changedKeys(ed.base, ed.doc);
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

/**
 * The editor's save bar, a card footer: why a save was refused, the
 * save's error (a 409 config_changed offers Reload from disk), and the
 * actions. While blocked is set (the JSON has an error), Save sends
 * nothing and says why.
 */
export function EditorBar({ ed, onSave, blocked }: { ed: StreamEditor; onSave(): void; blocked?: string }) {
  const changed = ed.error instanceof ApiError && ed.error.code === 'config_changed';
  const [refused, setRefused] = useState(false);
  useEffect(() => {
    if (blocked === undefined) setRefused(false);
  }, [blocked]);
  const save = () => {
    if (blocked === undefined) onSave();
    else setRefused(true);
  };
  return (
    <div className="card-footer editor-bar">
      {ed.restored && (
        <p className="page-note">Your edits from before you were signed out are back. They are not saved yet.</p>
      )}
      {ed.behind && (
        <p className="page-note">
          This stream was saved elsewhere after you began. Saving shows both versions so you can choose.
        </p>
      )}
      {ed.refusal !== null && (
        <div className="banner" data-tone="error" role="alert">
          <Icon name="warn" />
          <div className="banner-body">
            <p>{ed.refusal}</p>
          </div>
        </div>
      )}
      {ed.error !== null &&
        (changed ? (
          <div className="banner" data-tone="error" role="alert">
            <Icon name="warn" />
            <div className="banner-body">
              <p>The config file changed on disk, so the server takes no edit until it is reloaded.</p>
            </div>
            <Button onClick={() => ed.internals.setStep({ kind: 'reload' })}>Reload from disk</Button>
          </div>
        ) : (
          <ErrorBanner error={ed.error} />
        ))}
      {refused && blocked !== undefined && (
        <p className="field-error" role="alert">
          <Icon name="warn" size={14} />
          {blocked}
        </p>
      )}
      <div className="editor-actions">
        <Button variant="primary" busy={ed.busy} onClick={save}>
          Save
        </Button>
        {ed.dirty && (
          <Button variant="quiet" onClick={ed.discard}>
            Discard changes
          </Button>
        )}
      </div>
    </div>
  );
}
