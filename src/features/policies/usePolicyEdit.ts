import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'wouter';
import { ApiError, api } from '../../api/client';
import type { Policy } from '../../api/contract';
import { invalidate, keyOf, type Versioned } from '../../api/queries';
import { currentSession } from '../../api/session';
import { dropRescue, leaveNow, peekRescue, useLeaveGuard } from '../../app/leaveGuard';
import { useAnnounce, useToast } from '../../ui/Toasts';
import { APPLIED_TEXT, policyPath, putPolicy } from './actions';
import { checkPolicy, placePolicyErrors } from './check';
import { EMPTY_DRAFT, fromPolicy, type PolicyDraft, toPolicy, withUnknownOf } from './draft';

/** An edit: its draft, and the policy and ETag it was begun on. base is null for a new policy. */
interface Edit {
  base: Policy | null;
  etag: string | undefined;
  draft: PolicyDraft;
}

/** What Save's first press leaves to confirm: the stored policy, and the one to be sent. */
export interface PolicyReview {
  before: Policy | null;
  after: Policy;
}

/** Where the page moves focus next; n makes each request new. */
interface Focus {
  target: 'summary' | 'review' | 'save';
  n: number;
}

/** The policy editor's state and its actions. */
export interface PolicyEdit {
  isNew: boolean;
  draft: PolicyDraft;
  /** The server holds a token secret, which the mask stands for. */
  storedSecret: boolean;
  dirty: boolean;
  /** The draft came back after the session ended and the user signed in again. */
  restored: boolean;
  busy: boolean;
  /** Errors by control key (checkPolicy's), and a 422's lines that name no control; elsewhere: one is about another entry. */
  errors: Record<string, string>;
  unplaced: string[];
  elsewhere: boolean;
  /** What the save, or a read it needed, came to; null without an error. */
  failure: unknown;
  notice: string;
  review: PolicyReview | null;
  /** A 412 is being settled: someone else saved the policy. */
  conflict: boolean;
  conflictError: unknown;
  focus: Focus | null;
  /** An edit of the control at key, whose error goes. */
  change(key: string, d: PolicyDraft): void;
  discard(): void;
  save(): void;
  confirm(): void;
  back(): void;
  overwrite(): void;
  loadTheirs(): void;
  closeConflict(): void;
  /** Reads the config file again on the server (after a 409 config_changed); the draft stays. */
  reload(): Promise<void>;
}

const NOTHING_TO_SAVE = 'Nothing to save.';

const taken = (code: string) => `A policy named ${code} already exists.`;
const gone = (code: string) =>
  `Policy ${code} was deleted after you opened it. Your draft is kept here: copy what you need into a new policy.`;

const SAVED_AGAIN =
  'Someone saved it again before your version went in, so nothing was overwritten. Your draft is kept: choose again.';

const is = (err: unknown, status: number) => err instanceof ApiError && err.status === status;

/** Whether a policy of the code is there. */
async function exists(code: string): Promise<boolean> {
  try {
    await api(policyPath(code));
    return true;
  } catch (err) {
    if (is(err, 404)) return false;
    throw err;
  }
}

/** Whether the draft would send anything but what base holds. */
function differs(e: Edit): boolean {
  const base = e.base === null ? EMPTY_DRAFT : fromPolicy(e.base);
  return JSON.stringify(toPolicy(e.draft)) !== JSON.stringify(toPolicy(base));
}

/**
 * One policy's edit (stored) or a new one's (null): a free local draft,
 * checked at Save only; Save's review; the PUT with the ETag the draft was
 * begun on (none for a create, whose code is probed first, at each press);
 * the 412's two ways out; and the leave guard. The draft survives every
 * refusal. A draft with no change follows the stored policy as it is read
 * again.
 */
export function usePolicyEdit(stored: Versioned<Policy> | null): PolicyEdit {
  const isNew = stored === null;
  const toast = useToast();
  const announce = useAnnounce();
  const client = useQueryClient();
  const [, navigate] = useLocation();
  const guardKey = `policy:${stored?.data.code ?? ''}`;
  const [kept] = useState(() => (isNew ? undefined : peekRescue<Edit>(guardKey)));
  const [edit, setEdit] = useState<Edit | null>(kept ?? null);
  const [restored, setRestored] = useState(kept !== undefined);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [unplaced, setUnplaced] = useState<string[]>([]);
  const [elsewhere, setElsewhere] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);
  const [notice, setNotice] = useState('');
  const [review, setReview] = useState<PolicyReview | null>(null);
  const [busy, setBusy] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [conflictError, setConflictError] = useState<unknown>(null);
  const [focus, setFocus] = useState<Focus | null>(null);
  const focusOn = (target: Focus['target']) => setFocus((f) => ({ target, n: (f?.n ?? 0) + 1 }));
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  useEffect(() => {
    if (kept !== undefined) dropRescue(guardKey);
  }, [kept, guardKey]);

  // A draft with no change is dropped once the stored policy is another; a blank line typed is kept till then.
  const current: Edit =
    edit !== null && (edit.etag === stored?.etag || differs(edit))
      ? edit
      : {
          base: stored?.data ?? null,
          etag: stored?.etag,
          draft: stored === null ? EMPTY_DRAFT : fromPolicy(stored.data),
        };
  const { draft } = current;
  const { code } = draft;
  const dirty = differs(current);

  useLeaveGuard({
    key: guardKey,
    dirty,
    ask: () => ({
      title: 'Leave without saving?',
      body: isNew ? 'This new policy is not created yet.' : `Your edits to policy ${code} are not saved.`,
    }),
    rescue: () => (isNew ? undefined : current),
  });

  const clear = () => {
    setErrors({});
    setUnplaced([]);
    setElsewhere(false);
    setFailure(null);
    setNotice('');
  };

  /** Runs f with the page busy; what it throws is the save bar's to show. */
  const run = async (f: () => Promise<void>) => {
    setBusy(true);
    try {
      await f();
    } catch (err) {
      setReview(null);
      setFailure(err);
      focusOn('save');
    } finally {
      setBusy(false);
    }
  };

  /** Whether a new policy's code is free; one that is not is marked. */
  const free = async (): Promise<boolean> => {
    if (!isNew || !(await exists(code))) return true;
    setReview(null);
    setErrors({ code: taken(code) });
    focusOn('summary');
    return false;
  };

  const save = () => {
    if (busy) return;
    clear();
    if (!isNew && !dirty) {
      setNotice(NOTHING_TO_SAVE);
      return;
    }
    const bad = checkPolicy(draft, isNew);
    if (Object.keys(bad).length > 0) {
      setErrors(bad);
      focusOn('summary');
      return;
    }
    void run(async () => {
      if (!(await free())) return;
      setReview({ before: current.base, after: toPolicy(draft) });
      focusOn('review');
    });
  };

  /** The PUT; a refusal goes back to the draft, and a 412 to its dialog. */
  const send = async (p: Policy, etag: string | undefined) => {
    try {
      const { result } = await putPolicy(p, etag, client);
      toast({ text: APPLIED_TEXT[result.applied](p.code) });
      if (alive.current) leaveNow(() => navigate(`/policies/${encodeURIComponent(p.code)}`));
    } catch (err) {
      setReview(null);
      const changed = is(err, 412) && !isNew;
      setConflict(changed);
      if (changed) {
        // The dialog is open already when an overwrite meets one more save: only this line tells.
        setConflictError(conflict ? SAVED_AGAIN : null);
        return;
      }
      if (err instanceof ApiError && err.status === 422 && err.details.length > 0) {
        const at = placePolicyErrors(err.details, p.code);
        setErrors(at.placed);
        setUnplaced(at.unplaced);
        setElsewhere(at.elsewhere);
        focusOn('summary');
        return;
      }
      throw err;
    }
  };

  const confirm = () => {
    if (busy || review === null) return;
    void run(async () => {
      // Asked again: a PUT with no If-Match would replace a policy created since the first press.
      if (await free()) await send(review.after, current.etag);
    });
  };

  /** Settles a 412 with the policy as it is stored now, which the page's read gets too. */
  const settle = async (f: (fresh: Versioned<Policy>) => Promise<void> | void) => {
    if (busy) return;
    setConflictError(null);
    await run(async () => {
      let fresh: Versioned<Policy>;
      try {
        const r = await api<Policy>(policyPath(code));
        fresh = r.etag === undefined ? { data: r.data } : { data: r.data, etag: r.etag };
      } catch (err) {
        if (!is(err, 404)) {
          setConflictError(err);
          return;
        }
        setConflict(false);
        setFailure(gone(code));
        focusOn('save');
        return;
      }
      const s = currentSession();
      if (s !== null) client.setQueryData(keyOf(s, ['policy', code]), fresh);
      void invalidate(['policies'], client);
      await f(fresh);
    });
  };

  return {
    isNew,
    draft,
    storedSecret: (current.base?.token_secret ?? '') !== '',
    dirty,
    restored: restored && dirty,
    busy,
    errors,
    unplaced,
    elsewhere,
    failure,
    notice,
    review,
    conflict,
    conflictError,
    focus,
    change: (key, d) => {
      setEdit({ ...current, draft: d });
      // A change to a draft with none (discarded, theirs loaded, undone by hand) begins a new edit.
      if (!dirty) setRestored(false);
      setNotice('');
      setErrors(({ [key]: _, ...rest }) => rest);
    },
    discard: () => {
      clear();
      setEdit(null);
    },
    save,
    confirm,
    back: () => {
      if (busy) return;
      setReview(null);
      focusOn('save');
    },
    overwrite: () =>
      void settle(async (fresh) => {
        // The form cannot have changed what it does not know: that stays as it is stored now.
        const mine = withUnknownOf(draft, fresh.data);
        setEdit({ base: fresh.data, etag: fresh.etag, draft: mine });
        await send(toPolicy(mine), fresh.etag);
      }),
    loadTheirs: () =>
      void settle(() => {
        setConflict(false);
        clear();
        setEdit(null);
        announce('Your edit was discarded. The stored policy is loaded.');
        focusOn('save');
      }),
    closeConflict: () => {
      if (busy) return;
      setConflict(false);
      setConflictError(null);
      focusOn('save');
    },
    reload: () =>
      run(async () => {
        await api('/api/v1/reload', { method: 'POST' });
        setFailure(null);
        announce('Reloaded the config from disk. Your draft is kept.');
        focusOn('save');
        void invalidate([], client);
      }),
  };
}
