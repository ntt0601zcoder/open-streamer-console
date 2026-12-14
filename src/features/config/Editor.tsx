import type { EditorView } from '@codemirror/view';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearch } from 'wouter';
import { ApiError, api } from '../../api/client';
import { invalidate, useConfigStatus } from '../../api/queries';
import { navigateNow } from '../../app/hashLocation';
import { dropRescue, peekRescue, useLeaveGuard } from '../../app/leaveGuard';
import { redactText } from '../../lib/redact';
import { Button } from '../../ui/Button';
import { CodeEditor } from '../../ui/CodeEditor';
import { ConfirmDialog } from '../../ui/ConfirmDialog';
import { Dialog } from '../../ui/Dialog';
import { DiffView } from '../../ui/DiffView';
import { ErrorBanner } from '../../ui/ErrorBanner';
import { Icon } from '../../ui/icons';
import { Tabs } from '../../ui/Tabs';
import { useToast } from '../../ui/Toasts';
import { ApplyResult, type ApplyResultDoc } from './ApplyResult';
import { changedParts, lineTarget, type OutlineItem, outline, refTarget } from './outline';
import { TemplatesHelp } from './TemplatesHelp';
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

/**
 * The config editor (R-CN13): GET /config's masked YAML in CodeMirror, an
 * outline that moves the cursor, the users panel and the templates help.
 * Changes are reviewed in a merge view against the loaded text, then
 * applied with one PUT (application/yaml, If-Match). Masks are sent back as
 * they are, which keeps each stored secret.
 *
 * - 412 (any write since the load, a stream's PUT included, changes the
 *   ETag): the edit is kept; the operator merges onto the stored text or
 *   discards. Nothing is overwritten without a review.
 * - 409 config_changed (the file was edited on disk): Reload from disk,
 *   after a confirm that names the edits it loses.
 * - 422 and 400: the server's errors, redacted again, each with a jump to
 *   its line or entry.
 */
export function ConfigEditor() {
  const toast = useToast();
  const status = useConfigStatus();
  // Edits kept when the session ended come back, on the text they were made on: an Apply
  // then meets a 412 if the config changed since, and the merge view shows both.
  const [kept] = useState(() => peekRescue<Rescued>(RESCUE_KEY));
  const [base, setBase] = useState<Loaded | null>(kept?.base ?? null);
  const [draft, setDraft] = useState(kept?.draft ?? '');
  const [loadError, setLoadError] = useState<unknown>(null);
  const [mode, setMode] = useState<'edit' | 'review'>('edit');
  const [merging, setMerging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [result, setResult] = useState<{ title: string; doc: ApplyResultDoc } | null>(null);
  const [conflict, setConflict] = useState<'stale-etag' | 'changed-on-disk' | null>(null);
  const [confirmReload, setConfirmReload] = useState(false);
  const search = useSearch();
  const [side, setSide] = useState<SideTab>(() => sideOf(search));
  const view = useRef<EditorView | null>(null);
  const pendingJump = useRef<number | null>(null);

  const dirty = base !== null && draft !== base.text;
  const items = useMemo(() => outline(draft), [draft]);
  const lost = useMemo(() => (base === null ? [] : changedParts(base.text, draft)), [base, draft]);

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

  const moveCursor = (v: EditorView, at: number) => {
    v.dispatch({ selection: { anchor: Math.min(at, v.state.doc.length) }, scrollIntoView: true });
    v.focus();
  };

  /** Moves the editor's cursor to at, leaving the review for the editor first. */
  const jump = (at: number) => {
    if (mode === 'edit' && view.current !== null) {
      moveCursor(view.current, at);
      return;
    }
    pendingJump.current = at;
    setMode('edit');
  };

  const onView = (v: EditorView) => {
    view.current = v;
    const at = pendingJump.current;
    if (at === null) return;
    moveCursor(v, at);
    // Cleared after this commit, not now: StrictMode builds the view twice in one commit, and
    // the second view must get the jump too.
    setTimeout(() => {
      if (pendingJump.current === at) pendingJump.current = null;
    }, 0);
  };

  const review = () => {
    view.current = null;
    setMode('review');
  };

  const apply = async () => {
    if (base === null || busy) return;
    const sent = draft;
    setBusy(true);
    setRefusal(null);
    setError(null);
    try {
      const r = await api<ApplyResultDoc>(CONFIG, {
        method: 'PUT',
        text: sent,
        contentType: 'application/yaml',
        ifMatch: base.etag,
      });
      setResult({ title: 'Applied', doc: r.data });
      toast({ text: summary('Applied', r.data) });
      refreshAfterWrite();
      // The text as the server now serves it (comments it masks may differ from what was sent).
      const fresh = await fetchConfig().catch(() => ({ text: sent, etag: r.etag ?? r.data.etag }));
      setBase(fresh);
      setDraft(fresh.text);
      setMerging(false);
      view.current = null;
      setMode('edit');
    } catch (err) {
      if (err instanceof ApiError && err.status === 412) setConflict('stale-etag');
      else if (err instanceof ApiError && err.status === 409 && err.code === 'config_changed')
        setConflict('changed-on-disk');
      else if (err instanceof ApiError && (err.status === 422 || err.status === 400))
        setRefusal({ message: err.message, details: err.details, sent });
      else setError(err);
    } finally {
      setBusy(false);
    }
  };

  /** After a 412: the stored text becomes the left side, the edit stays on the right, to merge by hand. */
  const mergeWithStored = async () => {
    setBusy(true);
    try {
      const fresh = await fetchConfig();
      setBase(fresh);
      setConflict(null);
      setMerging(true);
      review();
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
      setDraft(fresh.text);
      setConflict(null);
      setMerging(false);
      setRefusal(null);
      view.current = null;
      setMode('edit');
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
      setDraft(fresh.text);
      setMerging(false);
      setRefusal(null);
      view.current = null;
      setMode('edit');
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
  const sideTabs = [
    {
      id: 'outline',
      label: 'Outline',
      panel: <OutlinePanel items={items} onJump={jump} />,
    },
    {
      id: 'users',
      label: 'Users',
      panel: (
        <UsersPanel text={draft} users={items.filter((o) => o.kind === 'user')} onChange={setDraft} onJump={jump} />
      ),
    },
    {
      id: 'templates',
      label: 'Templates',
      panel: <TemplatesHelp templates={items.filter((o) => o.kind === 'template')} onJump={jump} />,
    },
    { id: 'secrets', label: 'Secrets', panel: <SecretsHelp /> },
  ];

  return (
    <div className="cfg">
      <div className="cfg-notices">
        {kept !== undefined && dirty && (
          <div className="cfg-notice" role="status">
            <Icon name="info" />
            <p>Your edits from before you were signed out are back. They are not applied yet.</p>
          </div>
        )}
        {st?.stale === true && (
          <div className="cfg-notice" role="status">
            <Icon name="warn" />
            <p>
              The config file changed on the server's disk. Edits are refused until it is reloaded.{' '}
              <Button variant="secondary" className="btn--compact" onClick={() => setConfirmReload(true)}>
                Reload from disk
              </Button>
            </p>
          </div>
        )}
        {st !== undefined && st.restart_required.length > 0 && result === null && (
          <div className="cfg-notice" role="status">
            <Icon name="info" />
            <p>
              Waiting for a restart: <span className="mono">{st.restart_required.join(', ')}</span>
            </p>
          </div>
        )}
        {st?.last_reload_error !== undefined && st.last_reload_error !== '' && (
          <div className="cfg-notice" role="status">
            <Icon name="warn" />
            <p>The last reload failed: {redactText(st.last_reload_error)}</p>
          </div>
        )}
      </div>

      <div className="cfg-main">
        <div className="toolbar cfg-toolbar">
          {mode === 'edit' ? (
            <>
              <Button variant="primary" disabled={!dirty} onClick={review}>
                Review changes
              </Button>
              <Button variant="quiet" disabled={!dirty} onClick={() => setDraft(base.text)}>
                Undo all edits
              </Button>
            </>
          ) : (
            <>
              <Button variant="primary" busy={busy} disabled={!dirty} onClick={() => void apply()}>
                {busy ? 'Applying…' : 'Apply'}
              </Button>
              <Button variant="secondary" onClick={() => setMode('edit')}>
                Back to editing
              </Button>
            </>
          )}
          <span className="toolbar-end cfg-state" aria-live="off">
            {dirty ? (
              <span className="badge" data-dirty="true">
                Edits not applied
              </span>
            ) : (
              <span className="page-note">No edits</span>
            )}
          </span>
        </div>

        {error !== null && <ErrorBanner error={error} />}
        {refusal !== null && <RefusalList refusal={refusal} draft={draft} onJump={jump} />}

        {mode === 'edit' ? (
          <CodeEditor label="Config YAML" language="yaml" value={draft} onChange={setDraft} onView={onView} />
        ) : (
          <div className="cfg-review">
            {merging ? (
              <p className="cfg-warn" role="note">
                <Icon name="warn" size={16} /> The config changed since you opened it. The left side is the config
                stored now. Anything on the left that is not on the right is undone when you apply: carry it across
                first.
              </p>
            ) : (
              <p className="page-note">
                The left side is the config as loaded; the right side is yours and can still be edited.
              </p>
            )}
            <DiffView
              a={base.text}
              b={draft}
              aLabel={merging ? 'Stored now' : 'Loaded'}
              bLabel="Yours"
              language="yaml"
              {...(busy ? {} : { onChange: setDraft })}
            />
          </div>
        )}

        {result !== null && <ApplyResult title={result.title} result={result.doc} onDismiss={() => setResult(null)} />}
      </div>

      <aside className="cfg-side" aria-label="Config tools">
        <Tabs label="Config tools" tabs={sideTabs} selected={side} onSelect={chooseSide} />
      </aside>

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
    </div>
  );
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
    <div className="banner cfg-refusal" data-tone="error" role="alert">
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
                    <Button variant="quiet" className="btn--compact" onClick={() => onJump(place.at)}>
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

function OutlinePanel({ items, onJump }: { items: OutlineItem[]; onJump(at: number): void }) {
  if (items.length === 0) return <p className="page-note">The text has no sections yet.</p>;
  return (
    <nav aria-label="Outline">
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
        SRT passphrase, <span className="mono">sessions.token_secret</span>, any value under a key named secret, and
        every header value.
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
        <li>Users' password hashes are shown as they are: they are hashes, not passwords.</li>
      </ul>
    </div>
  );
}

export default ConfigEditor;
