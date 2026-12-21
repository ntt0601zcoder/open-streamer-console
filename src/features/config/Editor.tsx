import { EditorView } from '@codemirror/view';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearch } from 'wouter';
import { ApiError, api } from '../../api/client';
import { invalidate, type StreamList, useConfigStatus, useStreams, useV201 } from '../../api/queries';
import { navigateNow } from '../../app/hashLocation';
import { dropRescue, peekRescue, useLeaveGuard } from '../../app/leaveGuard';
import { redactText } from '../../lib/redact';
import { Button } from '../../ui/Button';
import { Card } from '../../ui/Card';
import { CodeEditor } from '../../ui/CodeEditor';
import { ConfirmDialog } from '../../ui/ConfirmDialog';
import { Dialog } from '../../ui/Dialog';
import { DiffView } from '../../ui/DiffView';
import { ErrorBanner } from '../../ui/ErrorBanner';
import { formatBytes } from '../../ui/format';
import { Icon } from '../../ui/icons';
import { Tabs } from '../../ui/Tabs';
import { useToast } from '../../ui/Toasts';
import { ApplyResult, type ApplyResultDoc } from './ApplyResult';
import { changedParts, type ErrorPlace, lineTarget, type OutlineItem, outline, refTarget } from './outline';
import { TemplatesHelp, type TemplateUse } from './TemplatesHelp';
import { UsersPanel } from './UsersPanel';
import '../../styles/config.css';

const CONFIG = '/api/v1/config';

interface Loaded {
  text: string;
  etag: string;
}

/** The server's refusal of a text (422 invalid_config, 400 bad_request), with the text it judged. */
interface Refusal {
  message: string;
  details: string[];
  sent: string;
}

/** GET /config: the masked text and its ETag, without which no PUT can be made. */
async function fetchConfig(signal?: AbortSignal): Promise<Loaded> {
  const r = await api<string>(CONFIG, signal === undefined ? {} : { signal });
  if (r.etag === undefined || typeof r.data !== 'string')
    throw new ApiError(r.status, 'bad-response', 'The server sent the config without an ETag, so it cannot be edited.');
  return { text: r.data, etag: r.etag };
}

/** Every read an apply or a reload can change: streams, states, the config's status. */
function refreshAfterWrite() {
  for (const tail of [['streams'], ['status'], ['stream'], ['resolved'], ['config-status'], ['config']])
    void invalidate(tail);
}

const listParts = (parts: string[]) => parts.join(', ');

/** The side panel's tabs, in order; ?tab names one (Admin › Users opens users). */
export const SIDE_TABS = ['outline', 'users', 'templates', 'secrets'] as const;
type SideTab = (typeof SIDE_TABS)[number];

/** The side tab a hash query names, or outline. */
function sideOf(search: string): SideTab {
  const t = new URLSearchParams(search).get('tab');
  return SIDE_TABS.find((s) => s === t) ?? 'outline';
}

/** The leave guard's name for this editor, and what it keeps when the session ends. */
const RESCUE_KEY = 'config';
interface Rescued {
  base: Loaded;
  draft: string;
}

/** The toast after an apply or a reload: how many streams changed, and any restart. */
function summary(verb: string, r: ApplyResultDoc): string {
  const changed = r.streams.filter((s) => s.applied !== 'unchanged').length;
  const streams = changed === 1 ? '1 stream changed' : `${changed} streams changed`;
  const restart = r.restart_required.length;
  return restart === 0
    ? `${verb}: ${streams}.`
    : `${verb}: ${streams}; ${restart === 1 ? '1 server key needs' : `${restart} server keys need`} a restart.`;
}

/** The most the server takes in one PUT /config (server config.MaxBytes, 4 MiB). */
export const MAX_CONFIG_BYTES = 4 << 20;
export const NOTHING_TO_SAVE = 'Nothing to save.';
/** Beside a Save that is off because the server takes no edit until the file is reloaded. */
export const STALE_REASON = 'Reload from disk first: the file on the server changed.';
const FILE_OPENED = 'The file is in the editor. Nothing is sent until you save and apply.';

const bytesOf = (text: string) => new TextEncoder().encode(text).length;
/** A size and the limit, in exact bytes when both would read the same (4.0 MiB and 4.0 MiB). */
function tooBig(what: string, n: number, limit: number): string {
  let size = formatBytes(n);
  let max = formatBytes(limit);
  if (size === max) {
    size = `${n.toLocaleString('en-US')} bytes`;
    max = `${limit.toLocaleString('en-US')} bytes`;
  }
  return `${what} is ${size}, and the server takes at most ${max}.`;
}

function templateUse(list: StreamList | undefined): ReadonlyMap<string, TemplateUse> | undefined {
  if (list === undefined) return undefined;
  const m = new Map<string, TemplateUse>();
  const add = (t: string | undefined, runtime: boolean) => {
    if (t === undefined || t === '') return;
    const u = m.get(t) ?? { streams: 0, runtime: 0 };
    u.streams++;
    if (runtime) u.runtime++;
    m.set(t, u);
  };
  for (const s of list.streams ?? []) add(s.template, false);
  for (const r of list.runtime ?? []) add(r.template, true);
  return m;
}

interface Jump {
  at: number;
  /** A click focuses the editor; a deep link only moves its cursor there. */
  focus: boolean;
}

/**
 * The config editor (R-CN13): GET /config's masked YAML in CodeMirror, an
 * outline that moves the cursor, the users panel and the templates help.
 *
 * The text is a free local draft (the user's model of 2026-12-15): nothing
 * is checked while typing. Save is two steps, as in v1. Its first press
 * checks the draft (a change at all, the server's size limit) and opens a
 * review: what changes, what should happen and the loaded text against
 * the draft. Nothing is sent until Apply, which makes one PUT
 * (application/yaml, If-Match). Masks are sent back as they are, which
 * keeps each stored secret.
 *
 * - 412 (any write since the load, a stream's PUT included, changes the
 *   ETag): the edit is kept; the operator merges onto the stored text or
 *   discards. Nothing is overwritten without a review.
 * - 409 config_changed (the file was edited on disk): Reload from disk,
 *   after a confirm that names the edits it loses.
 * - 422 and 400: back to the editor with the server's errors, redacted
 *   again, each with a jump to its line or entry, and those lines marked.
 *
 * maxBytes is the server's size limit; only a test lowers it, as a draft of
 * 4 MiB takes the editor many seconds to lay out.
 */
export function ConfigEditor({ maxBytes = MAX_CONFIG_BYTES }: { maxBytes?: number }) {
  const toast = useToast();
  const status = useConfigStatus();
  const streamList = useStreams();
  const v201 = useV201();
  // Edits kept when the session ended come back, on the text they were made on: an Apply
  // then meets a 412 if the config changed since, and the merge view shows both.
  const [kept] = useState(() => peekRescue<Rescued>(RESCUE_KEY));
  const [base, setBase] = useState<Loaded | null>(kept?.base ?? null);
  const [draft, setDraft] = useState(kept?.draft ?? '');
  const [loadError, setLoadError] = useState<unknown>(null);
  const [reviewing, setReviewing] = useState(false);
  const [merging, setMerging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const [checkError, setCheckError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [applyError, setApplyError] = useState<unknown>(null);
  const [result, setResult] = useState<{ title: string; doc: ApplyResultDoc } | null>(null);
  const [conflict, setConflict] = useState<'stale-etag' | 'changed-on-disk' | null>(null);
  const [confirmReload, setConfirmReload] = useState(false);
  const [pendingFile, setPendingFile] = useState<string | null>(null);
  const search = useSearch();
  const [side, setSide] = useState<SideTab>(() => sideOf(search));
  const view = useRef<EditorView | null>(null);
  const pendingJump = useRef<Jump | null>(null);
  const jumpedFor = useRef<string | null>(null);
  const jumpedForSection = useRef<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const dirty = base !== null && draft !== base.text;
  const stale = status.data?.stale === true;
  const items = useMemo(() => outline(draft), [draft]);
  const lost = useMemo(() => (base === null ? [] : changedParts(base.text, draft)), [base, draft]);
  const usage = useMemo(() => templateUse(streamList.data), [streamList.data]);
  const wanted = new URLSearchParams(search).get('t');
  const wantedSection = new URLSearchParams(search).get('section');
  // The lines the server refused, found in the text as it is now (as the list's jumps are).
  const marks = useMemo(
    () => (refusal === null ? [] : refusalPlaces(refusal, draft).map((p) => p.at)),
    [refusal, draft],
  );

  /** Every edit of the draft: the text, the users panel, a merge, a file. A check's error goes with it. */
  const edit = useCallback((text: string) => {
    setDraft(text);
    setCheckError(null);
    setNotice(null);
  }, []);

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoadError(null);
    try {
      const fresh = await fetchConfig(signal);
      setBase(fresh);
      setDraft(fresh.text);
    } catch (err) {
      if (signal?.aborted) return;
      setLoadError(err);
    }
  }, []);

  useEffect(() => {
    if (kept !== undefined) {
      dropRescue(RESCUE_KEY);
      return;
    }
    const ac = new AbortController();
    void load(ac.signal);
    return () => ac.abort();
  }, [load, kept]);

  // A later ?tab (Admin › Users while this page is open) moves the side panel; the draft stays.
  useEffect(() => {
    setSide(sideOf(search));
  }, [search]);

  // The side tab is kept in the address, replaced in place: no history entry and no leave
  // question, since the editor and its draft stay mounted.
  const chooseSide = (id: string) => {
    const tab = sideOf(`tab=${encodeURIComponent(id)}`);
    setSide(tab);
    navigateNow(tab === 'outline' ? '/config' : `/config?tab=${tab}`, { replace: true });
  };

  // Leaving with edits that are not applied asks first (the app's leave guard); a session that
  // ends while they are open keeps them for this user's next sign-in in this tab.
  useLeaveGuard({
    key: RESCUE_KEY,
    dirty,
    ask: () => ({
      title: 'Leave without applying?',
      body: `Your edits are not applied: ${listParts(lost)}.`,
    }),
    rescue: () => (base === null ? undefined : { base, draft }),
  });

  const moveCursor = (v: EditorView, j: Jump) => {
    const at = Math.min(j.at, v.state.doc.length);
    // The entry near the top of the view, so what it holds shows under it.
    v.dispatch({ selection: { anchor: at }, effects: EditorView.scrollIntoView(at, { y: 'start', yMargin: 48 }) });
    if (j.focus) v.focus();
  };

  /**
   * Moves the editor's cursor now, and keeps the jump for a view built later: CodeMirror may
   * still be loading, and StrictMode builds the view again in the same commit. It is dropped
   * once a view has had it.
   */
  const jumpTo = (j: Jump) => {
    pendingJump.current = j;
    if (view.current !== null) moveCursor(view.current, j);
    setTimeout(() => {
      if (pendingJump.current === j && view.current !== null) pendingJump.current = null;
    }, 0);
  };
  const jump = (at: number) => jumpTo({ at, focus: true });

  // A link to a template (#/config?tab=templates&t=<name>) puts the cursor on it, once per name.
  // biome-ignore lint/correctness/useExhaustiveDependencies: jumpTo reads refs only.
  useEffect(() => {
    if (base === null || wanted === null || wanted === jumpedFor.current) return;
    jumpedFor.current = wanted;
    const t = items.find((o) => o.kind === 'template' && o.label === wanted);
    if (t !== undefined) jumpTo({ at: t.from, focus: false });
  }, [base, wanted, items]);

  // A link to a top-level section (#/config?section=webhooks, from Webhooks) puts the cursor on it, once.
  // biome-ignore lint/correctness/useExhaustiveDependencies: jumpTo reads refs only.
  useEffect(() => {
    if (base === null || wantedSection === null || wantedSection === jumpedForSection.current) return;
    jumpedForSection.current = wantedSection;
    const at = items.find((o) => o.kind === 'section' && o.label === wantedSection);
    if (at !== undefined) jumpTo({ at: at.from, focus: false });
  }, [base, wantedSection, items]);

  const onView = (v: EditorView) => {
    view.current = v;
    const j = pendingJump.current;
    if (j === null) return;
    moveCursor(v, j);
    // Cleared after this commit, not now: StrictMode builds the view twice in one commit, and
    // the second view must get the jump too.
    setTimeout(() => {
      if (pendingJump.current === j) pendingJump.current = null;
    }, 0);
  };

  /** Save's first press: the checks, then the review. Nothing is sent. */
  const save = () => {
    if (base === null || stale) return;
    setNotice(null);
    if (!dirty) {
      setNotice(NOTHING_TO_SAVE);
      return;
    }
    const n = bytesOf(draft);
    if (n > maxBytes) {
      setCheckError(tooBig('The config', n, maxBytes));
      return;
    }
    setCheckError(null);
    setApplyError(null);
    setReviewing(true);
  };

  const discard = () => {
    if (base === null) return;
    edit(base.text);
    setMerging(false);
    setRefusal(null);
  };

  const takeFile = (text: string) => {
    edit(text);
    setNotice(FILE_OPENED);
  };

  /** Open a file…: a local YAML file into the draft. Nothing is sent until Save and Apply. */
  const openFile = async (file: File | undefined) => {
    if (fileInput.current !== null) fileInput.current.value = '';
    if (file === undefined) return;
    if (file.size > maxBytes) {
      setCheckError(tooBig('The file', file.size, maxBytes));
      return;
    }
    let text: string;
    try {
      text = (await file.text()).replace(/\r\n?/g, '\n');
    } catch {
      setCheckError('The file could not be read.');
      return;
    }
    if (dirty && text !== draft) setPendingFile(text);
    else takeFile(text);
  };

  const apply = async () => {
    if (base === null || busy) return;
    const sent = draft;
    setBusy(true);
    setRefusal(null);
    setError(null);
    setApplyError(null);
    try {
      const r = await api<ApplyResultDoc>(CONFIG, {
        method: 'PUT',
        text: sent,
        contentType: 'application/yaml',
        ifMatch: base.etag,
      });
      setReviewing(false);
      setResult({ title: 'Applied', doc: r.data });
      toast({ text: summary('Applied', r.data) });
      refreshAfterWrite();
      // The text as the server now serves it (comments it masks may differ from what was sent).
      const fresh = await fetchConfig().catch(() => ({ text: sent, etag: r.etag ?? r.data.etag }));
      setBase(fresh);
      setDraft(fresh.text);
      setMerging(false);
    } catch (err) {
      if (err instanceof ApiError && err.status === 412) {
        setReviewing(false);
        setConflict('stale-etag');
      } else if (err instanceof ApiError && err.status === 409 && err.code === 'config_changed') {
        setReviewing(false);
        setConflict('changed-on-disk');
      } else if (err instanceof ApiError && (err.status === 422 || err.status === 400)) {
        // Back to the editor, with the errors on their lines.
        setReviewing(false);
        setRefusal({ message: err.message, details: err.details, sent });
      } else setApplyError(err);
    } finally {
      setBusy(false);
    }
  };

  /** Esc, the cross and Back to edit do nothing while Apply is in flight: a failure it ends in shows in the review. */
  const closeReview = () => {
    if (!busy) setReviewing(false);
  };

  /** After a 412: the stored text becomes the left side, the edit stays on the right, to merge by hand. */
  const mergeWithStored = async () => {
    setBusy(true);
    try {
      const fresh = await fetchConfig();
      setBase(fresh);
      setConflict(null);
      setMerging(true);
      setApplyError(null);
      setReviewing(true);
    } catch (err) {
      setConflict(null);
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  const discardAndReload = async () => {
    setBusy(true);
    try {
      const fresh = await fetchConfig();
      setBase(fresh);
      edit(fresh.text);
      setConflict(null);
      setMerging(false);
      setRefusal(null);
    } catch (err) {
      setConflict(null);
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  const reloadFromDisk = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api<ApplyResultDoc>('/api/v1/reload', { method: 'POST' });
      setResult({ title: 'Reloaded from disk', doc: r.data });
      toast({ text: summary('Reloaded from disk', r.data) });
      refreshAfterWrite();
      const fresh = await fetchConfig();
      setBase(fresh);
      edit(fresh.text);
      setMerging(false);
      setRefusal(null);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
      setConfirmReload(false);
      setConflict(null);
    }
  };

  if (base === null) {
    return loadError !== null ? (
      <ErrorBanner error={loadError} onRetry={() => void load()} />
    ) : (
      <p className="page-note" aria-busy="true">
        Reading the config…
      </p>
    );
  }

  const st = status.data;
  const templates = items.filter((o) => o.kind === 'template');
  const sideTabs = [
    {
      id: 'outline',
      label: 'Outline',
      panel: (
        <OutlinePanel
          items={items}
          onJump={jump}
          {...(wantedSection !== null && !items.some((o) => o.kind === 'section' && o.label === wantedSection)
            ? { missing: wantedSection }
            : {})}
        />
      ),
    },
    {
      id: 'users',
      label: 'Users',
      panel: <UsersPanel text={draft} users={items.filter((o) => o.kind === 'user')} onChange={edit} onJump={jump} />,
    },
    {
      id: 'templates',
      label: 'Templates',
      panel: (
        <TemplatesHelp
          templates={templates}
          v201={v201}
          onJump={jump}
          {...(usage === undefined ? {} : { usage })}
          {...(wanted !== null && !templates.some((t) => t.label === wanted) ? { missing: wanted } : {})}
        />
      ),
    },
    { id: 'secrets', label: 'Secrets', panel: <SecretsHelp /> },
  ];

  const actions = (
    <>
      <input
        ref={fileInput}
        type="file"
        accept=".yaml,.yml,application/yaml,text/yaml"
        hidden
        aria-label="Config file to open"
        onChange={(e) => void openFile(e.currentTarget.files?.[0])}
      />
      <Button size="sm" icon="upload" onClick={() => fileInput.current?.click()}>
        Open a file…
      </Button>
      {dirty && (
        <Button size="sm" variant="quiet" onClick={discard}>
          Discard changes
        </Button>
      )}
      {stale && <span className="cfg-reason">{STALE_REASON}</span>}
      <Button size="sm" variant="primary" disabled={stale} onClick={save}>
        Save
      </Button>
    </>
  );

  const footer = (
    <div className="cfg-status">
      <span className={dirty ? 'cfg-dirty' : 'text-secondary'}>
        {dirty && <span className="status-dot status-dot-animated bg-warning" aria-hidden="true" />}
        {dirty ? `Unsaved changes in ${listParts(lost)}` : 'No unsaved changes'}
      </span>
      <span className="cfg-notice-line" role="status">
        {notice ?? ''}
      </span>
    </div>
  );

  return (
    <div className="cfg">
      <div className="cfg-notices">
        {kept !== undefined && dirty && (
          <div className="alert banner" data-tone="info" role="status">
            <Icon name="info" />
            <p>Your edits from before you were signed out are back. They are not applied yet.</p>
          </div>
        )}
        {stale && (
          <div className="alert banner" data-tone="warn" role="status">
            <Icon name="warn" />
            <p>
              The config file changed on the server's disk. Edits are refused until it is reloaded.{' '}
              <Button size="sm" onClick={() => setConfirmReload(true)}>
                Reload from disk
              </Button>
            </p>
          </div>
        )}
        {st !== undefined && st.restart_required.length > 0 && result === null && (
          <div className="alert banner" data-tone="info" role="status">
            <Icon name="info" />
            <p>
              Waiting for a restart: <span className="mono">{st.restart_required.join(', ')}</span>
            </p>
          </div>
        )}
        {st?.last_reload_error !== undefined && st.last_reload_error !== '' && (
          <div className="alert banner" data-tone="warn" role="status">
            <Icon name="warn" />
            <p>The last reload failed: {redactText(st.last_reload_error)}</p>
          </div>
        )}
      </div>

      <div className="row row-cards cfg-row">
        <div className="col-lg-8 cfg-main">
          {error !== null && <ErrorBanner error={error} />}
          {checkError !== null && (
            <div className="alert alert-danger banner" data-tone="error" role="alert">
              <Icon name="warn" />
              <p>
                <strong>Not saved:</strong> {checkError}
              </p>
            </div>
          )}
          {refusal !== null && <RefusalList refusal={refusal} draft={draft} onJump={jump} />}
          {result !== null && (
            <ApplyResult title={result.title} result={result.doc} onDismiss={() => setResult(null)} />
          )}
          <Card
            title="Config YAML"
            subtitle="The server's whole config in one document, as the server sends it: what it masks shows as xxxxx."
            actions={actions}
            className="cfg-card"
            flush
            footer={footer}
          >
            <CodeEditor
              label="Config YAML"
              language="yaml"
              value={draft}
              onChange={edit}
              onView={onView}
              marks={marks}
            />
          </Card>
        </div>

        <div className="col-lg-4 cfg-aside">
          <section className="card cfg-side" aria-label="Config tools">
            <Tabs label="Config tools" tabs={sideTabs} selected={side} onSelect={chooseSide} inCard />
          </section>
        </div>
      </div>

      <Dialog
        open={reviewing}
        size="xl"
        title={merging ? 'Merge with the stored config' : 'Review the save'}
        onClose={closeReview}
        footer={
          <>
            <Button variant="quiet" busy={busy} onClick={closeReview}>
              Back to edit
            </Button>
            <Button variant="primary" busy={busy} onClick={() => void apply()}>
              {busy ? 'Applying…' : 'Apply'}
            </Button>
          </>
        }
      >
        <p className="cfg-review-lede">Nothing is sent until you press Apply.</p>
        {merging && (
          <div className="alert banner" data-tone="warn" role="note">
            <Icon name="warn" />
            <p>
              The config changed since you opened it. The left side is the config stored now. Anything on the left that
              is not on the right is undone when you apply: carry it across first, on the right.
            </p>
          </div>
        )}
        <div className="cfg-review-grid">
          <div>
            <h3 className="cfg-review-title">What changes</h3>
            <ul className="cfg-review-list">
              {lost.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          </div>
          <div>
            <h3 className="cfg-review-title">What should happen</h3>
            <p className="m-0">
              The server checks the whole config, then applies it in one step. Each stream it reaches is changed in
              place, rebuilt, started, stopped or deleted, and this page lists what happened to each. Server keys that
              only a restart changes are listed too.
            </p>
          </div>
        </div>
        <DiffView
          a={base.text}
          b={draft}
          aLabel={merging ? 'Stored now' : 'Loaded'}
          bLabel="Yours"
          language="yaml"
          {...(merging && !busy ? { onChange: edit } : {})}
        />
        {applyError !== null && <ErrorBanner error={applyError} />}
      </Dialog>

      <Dialog
        open={conflict === 'stale-etag'}
        title="Changed since you opened it"
        onClose={() => setConflict(null)}
        footer={
          <>
            <Button variant="quiet" busy={busy} onClick={() => void discardAndReload()}>
              Discard my edits and reload
            </Button>
            <Button variant="primary" busy={busy} onClick={() => void mergeWithStored()}>
              Merge with the stored config
            </Button>
          </>
        }
      >
        <p>
          The config was changed after you loaded it, by another editor or by a stream's edit. Nothing was applied, and
          your edits are kept.
        </p>
        <p>Merge shows the stored config beside yours so you can carry its changes across before applying.</p>
      </Dialog>

      <Dialog
        open={conflict === 'changed-on-disk'}
        title="The config file changed on disk"
        onClose={() => setConflict(null)}
        footer={
          <>
            <Button variant="quiet" onClick={() => setConflict(null)}>
              Keep editing
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                setConflict(null);
                setConfirmReload(true);
              }}
            >
              Reload from disk…
            </Button>
          </>
        }
      >
        <p>
          Someone edited the file on the server. The server refuses every edit until the file is reloaded, so nothing
          was applied.
        </p>
      </Dialog>

      <ConfirmDialog
        open={confirmReload}
        title="Reload from disk?"
        confirmLabel={dirty ? 'Reload and lose my edits' : 'Reload from disk'}
        danger={dirty}
        busy={busy}
        onConfirm={() => void reloadFromDisk()}
        onCancel={() => setConfirmReload(false)}
      >
        <p>The server applies the file as it is on its disk, and this page loads it.</p>
        {dirty && <p>Your edits that are not applied are lost: {listParts(lost)}.</p>}
      </ConfirmDialog>

      <ConfirmDialog
        open={pendingFile !== null}
        title="Replace your edits with the file?"
        confirmLabel="Replace with the file"
        danger
        onConfirm={() => {
          if (pendingFile !== null) takeFile(pendingFile);
          setPendingFile(null);
        }}
        onCancel={() => setPendingFile(null)}
      >
        <p>The file takes the place of the whole text. Your edits that are not applied are lost: {listParts(lost)}.</p>
      </ConfirmDialog>
    </div>
  );
}

/** Each error's place in the text as it is now: an entry wins over a line once the text has changed. */
function refusalPlaces(refusal: Refusal, draft: string): ErrorPlace[] {
  const changed = draft !== refusal.sent;
  const out: ErrorPlace[] = [];
  for (const d of refusal.details) {
    const line = lineTarget(draft, d);
    const ref = refTarget(draft, d);
    const place = changed ? (ref ?? line) : (line ?? ref);
    if (place !== null) out.push(place);
  }
  return out;
}

/**
 * The server's errors, redacted again (the server already hides secrets),
 * each with a jump when it names a place. Places are found in the current
 * text: an entry (`streams[3]`) is still found after more edits, while a
 * line number counts in the text that was sent. So once the text has
 * changed, an entry wins over a line, and the list says lines may be off.
 */
function RefusalList({ refusal, draft, onJump }: { refusal: Refusal; draft: string; onJump(at: number): void }) {
  const changed = draft !== refusal.sent;
  const hasLine = refusal.details.some((d) => lineTarget(draft, d) !== null);
  return (
    <div className="alert alert-danger banner cfg-refusal" data-tone="error" role="alert">
      <Icon name="warn" />
      <div className="banner-body">
        <p>
          <strong>Not applied:</strong> {redactText(refusal.message)}
        </p>
        {changed && hasLine && <p>The text has changed since, so the line numbers may be off.</p>}
        {refusal.details.length > 0 && (
          <ul className="cfg-errors">
            {refusal.details.map((d, i) => {
              const line = lineTarget(draft, d);
              const ref = refTarget(draft, d);
              const place = changed ? (ref ?? line) : (line ?? ref);
              return (
                // biome-ignore lint/suspicious/noArrayIndexKey: errors are plain lines that can repeat.
                <li key={i}>
                  <span className="mono">{redactText(d)}</span>
                  {place !== null && (
                    <Button size="sm" variant="quiet" onClick={() => onJump(place.at)}>
                      Go to {place.name}
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}

/** The outline; missing names a section a link asked for that the text lacks. */
function OutlinePanel({
  items,
  onJump,
  missing,
}: {
  items: OutlineItem[];
  onJump(at: number): void;
  missing?: string;
}) {
  const note = missing !== undefined && (
    <div className="alert banner" data-tone="warn" role="status">
      <Icon name="warn" />
      <p>
        This config has no <span className="mono">{missing}</span> section yet. Add a top-level{' '}
        <span className="mono">{missing}:</span> section here, then Apply.
      </p>
    </div>
  );
  if (items.length === 0)
    return (
      <>
        {note}
        <p className="page-note">The text has no sections yet.</p>
      </>
    );
  return (
    <nav aria-label="Outline">
      {note}
      <ul className="cfg-outline">
        {items.map((o) => (
          <li key={`${o.kind}:${o.label}@${o.from}`} data-kind={o.kind}>
            <button type="button" className="cfg-outline-item" onClick={() => onJump(o.from)}>
              <span className={o.kind === 'section' ? undefined : 'mono'}>{o.label}</span>
              {o.kind === 'user' && o.meta?.role !== undefined && <span className="page-note">{o.meta.role}</span>}
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** What xxxxx means in this text, and what survives a round trip (README, Secrets). */
function SecretsHelp() {
  return (
    <div className="cfg-help">
      <p>
        <code className="mono">xxxxx</code> stands for a stored secret: a password or key inside a URL, a stream key, an
        SRT passphrase, <span className="mono">sessions.token_secret</span>, a user's password hash, any value under a
        key named secret, and every header value.
      </p>
      <ul className="cfg-help-list">
        <li>
          Leave <code className="mono">xxxxx</code> as it is to keep the stored secret. To change a secret, replace the
          whole <code className="mono">xxxxx</code> with the new value.
        </li>
        <li>
          A mask stands for its secret only in the URL around it, in the same stream. Change the host, port, user, path
          or query of a masked URL, or copy it into another stream, and the server refuses it: retype the whole URL with
          its secret. A header value shown as <code className="mono">xxxxx</code> follows its input's URL the same way,
          and a URL the server cannot read shows as a bare <code className="mono">xxxxx</code> and must be retyped too.
        </li>
        <li>
          A comment that held a secret shows <code className="mono">xxxxx</code>. Applying writes that mask into the
          file, so the secret in the comment is gone for good.
        </li>
        <li>
          <span className="mono">server.api.cors.headers</span> lists header names, so it shows as written. A comment
          beside it is masked, as beside any headers key.
        </li>
        <li>
          The server keeps a password hash shown as <code className="mono">xxxxx</code> by the user's name, and refuses
          one under a new or changed name: set that user's password again. A server older than v2.0.1 shows the password
          hashes as they are: they are hashes, not passwords.
        </li>
      </ul>
    </div>
  );
}

export default ConfigEditor;
