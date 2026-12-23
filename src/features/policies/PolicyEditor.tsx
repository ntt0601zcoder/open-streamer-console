import { type ReactNode, type Ref, useEffect, useId, useRef, useState } from 'react';
import { Link } from 'wouter';
import { ApiError } from '../../api/client';
import { type Policy, routeMissing } from '../../api/contract';
import { usePolicy, useV201, type Versioned } from '../../api/queries';
import { redactText } from '../../lib/redact';
import { Button } from '../../ui/Button';
import { Card } from '../../ui/Card';
import { ConfirmDialog } from '../../ui/ConfirmDialog';
import { Dialog } from '../../ui/Dialog';
import { DiffView } from '../../ui/DiffView';
import { ErrorBanner } from '../../ui/ErrorBanner';
import { Field } from '../../ui/Field';
import { Icon } from '../../ui/icons';
import { SecretField } from '../../ui/SecretField';
import { useSaveBarHeight } from '../../ui/useSaveBarHeight';
import { SwitchField, TextField } from '../streams/editor/sections/controls';
import { UnknownKeys } from '../streams/editor/UnknownKeys';
import { LIST_KEYS, type ListKey, prettyPolicy } from './draft';
import { PolicyEditHead } from './PolicyEditHead';
import { NoPolicies, NoSuchPolicy, noSuchPolicy } from './PolicyNotes';
import { LIST_LABEL, unknownIn } from './rules';
import { type PolicyEdit, type PolicyReview, usePolicyEdit } from './usePolicyEdit';
import './policies.css';

/** The controls' names, in the page's order: the summary's lines follow it. size has no control. */
const LABELS: Record<string, string> = {
  code: 'Code',
  name: 'Name',
  description: 'Description',
  require_token: 'Require a play token',
  token_secret: 'Token secret',
  ...Object.fromEntries(LIST_KEYS.map((k) => [`lists.${k}`, LIST_LABEL[k]])),
};

/**
 * The policy editor (#/new-policy with no code, #/policies/<code>/edit):
 * v1's policy dialog as a page. A free draft, checks at Save, a review
 * with the diff, then the write (usePolicyEdit). The stored token secret
 * never reaches it: the server sends the mask, and a typed one shows in
 * its password field only.
 */
export default function PolicyEditor({ code }: { code?: string }) {
  return code === undefined ? <NewPolicy /> : <StoredPolicy code={code} />;
}

function NewPolicy() {
  const v201 = useV201();
  if (v201) return <Editor stored={null} />;
  return (
    <Shell>
      <NoPolicies />
    </Shell>
  );
}

function StoredPolicy({ code }: { code: string }) {
  const read = usePolicy(code);
  // Once read, the editor stays while a later read fails: the draft is the user's work.
  if (read.data !== undefined) return <Editor stored={read.data} />;
  let body: ReactNode;
  if (noSuchPolicy(read.error)) body = <NoSuchPolicy code={code} />;
  else if (routeMissing(read.error)) body = <NoPolicies />;
  else if (read.error !== null) body = <ErrorBanner error={read.error} onRetry={() => void read.refetch()} />;
  else
    body = (
      <p className="page-note" aria-busy="true">
        Reading the policy…
      </p>
    );
  return <Shell code={code}>{body}</Shell>;
}

function Shell({ code, children }: { code?: string; children: ReactNode }) {
  return (
    <section className="os-page sd-editor">
      <PolicyEditHead {...(code === undefined ? {} : { code })} />
      {children}
    </section>
  );
}

function Editor({ stored }: { stored: Versioned<Policy> | null }) {
  const m = usePolicyEdit(stored);
  const summary = useRef<HTMLDivElement>(null);
  const reviewTitle = useRef<HTMLHeadingElement>(null);
  const saveBtn = useRef<HTMLButtonElement>(null);

  const f = m.focus;
  useEffect(() => {
    if (f === null) return;
    const el = { summary, review: reviewTitle, save: saveBtn }[f.target].current;
    if (f.target === 'review') el?.scrollIntoView?.({ block: 'start' });
    el?.focus({ preventScroll: f.target === 'review' });
  }, [f]);

  return (
    <section className="os-page sd-editor">
      <PolicyEditHead {...(m.isNew ? {} : { code: m.draft.code })}>
        <p className="editor-status text-secondary m-0" role="status">
          {m.dirty ? 'Unsaved changes' : 'No unsaved changes'}
        </p>
      </PolicyEditHead>
      <div className="editor-column">
        {m.review !== null ? (
          <Review m={m} review={m.review} titleRef={reviewTitle} />
        ) : (
          <>
            <Summary m={m} ref={summary} />
            <UnknownKeys of="policy" keys={Object.keys(m.draft.unknown ?? {})}>
              <Link href="/config" className="btn">
                Open Config
              </Link>
            </UnknownKeys>
            {/* No edit while a save is checked or sent: what is reviewed is what is written. */}
            <div className="editor-column" inert={m.busy}>
              <PolicyCard m={m} />
              <TokenCard m={m} />
              <ListsCard
                m={m}
                title="Addresses"
                keys={['deny_ips', 'allow_ips']}
                hint="One IPv4 or IPv6 address or CIDR per line. A denied address is refused first; with an allow list, only those pass."
              />
              <ListsCard
                m={m}
                title="Countries"
                keys={['deny_countries', 'allow_countries']}
                hint="Two-letter codes, one per line. The server needs a GeoIP database (sessions.geoip_db); without one, a country rule refuses everyone."
              />
              <ListsCard
                m={m}
                title="Players"
                keys={['deny_user_agents', 'allow_user_agents']}
                hint="Part of the player's User-Agent, one per line, matched without case. SRT sends none, so an allow list refuses SRT; RTMP sends its flashVer."
              />
              <ListsCard
                m={m}
                title="Page domains"
                keys={['allowed_domains']}
                hint="Host names, one per line: example.com also covers play.example.com. Only HTTP sends a Referer, so this list refuses RTMP, RTSP and SRT, and any request without one."
              />
            </div>
            <SaveBar m={m} saveRef={saveBtn} />
          </>
        )}
      </div>
      {m.conflict && <Conflict m={m} />}
    </section>
  );
}

/** The error of the control at key, redacted; absent without one. */
const errorOf = (m: PolicyEdit, key: string) => {
  const text = m.errors[key];
  return text === undefined ? {} : { error: redactText(text) };
};

function PolicyCard({ m }: { m: PolicyEdit }) {
  const d = m.draft;
  return (
    <Card title="Policy" className="editor-card">
      <div className="editor-fields">
        {m.isNew ? (
          <TextField
            label="Code"
            hint="Streams name the policy by its code, which cannot change later."
            {...errorOf(m, 'code')}
            ekey="code"
            mono
            value={d.code}
            onChange={(code) => m.change('code', { ...d, code })}
          />
        ) : (
          <div className="field">
            <div className="field-label">Code</div>
            <p className="font-monospace pol-code-text">{d.code}</p>
          </div>
        )}
        <TextField
          label="Name"
          {...errorOf(m, 'name')}
          ekey="name"
          value={d.name}
          onChange={(name) => m.change('name', { ...d, name })}
        />
        <Field label="Description" hint="No line breaks." {...errorOf(m, 'description')}>
          {(p) => (
            <textarea
              {...p}
              className="input pol-text"
              rows={3}
              data-ekey="description"
              value={d.description}
              onChange={(e) => m.change('description', { ...d, description: e.target.value })}
            />
          )}
        </Field>
      </div>
    </Card>
  );
}

function TokenCard({ m }: { m: PolicyEdit }) {
  const d = m.draft;
  return (
    <Card title="Token" className="editor-card">
      <div className="editor-fields">
        <SwitchField
          label="Require a play token"
          hint="A server play token (the console's Play preview, the Tokens page) or a token signed with this policy's secret passes."
          {...errorOf(m, 'require_token')}
          ekey="require_token"
          checked={d.require_token}
          onChange={(require_token) => m.change('require_token', { ...d, require_token })}
        />
        <SecretField
          label="Token secret"
          value={d.token_secret}
          onChange={(token_secret) => m.change('token_secret', { ...d, token_secret })}
          stored={m.storedSecret}
          hint="Sign tokens for this policy with it (openstreamer sign-token -policy <code>). Empty: only server tokens pass."
          {...errorOf(m, 'token_secret')}
          ekey="token_secret"
        />
      </div>
    </Card>
  );
}

/** A card of lists, each a text with an entry per line, under the hint they share. */
function ListsCard({ m, title, keys, hint }: { m: PolicyEdit; title: string; keys: readonly ListKey[]; hint: string }) {
  const hintId = useId();
  const d = m.draft;
  return (
    <Card title={title} className="editor-card">
      <p className="field-hint" id={hintId}>
        {hint}
      </p>
      <div className="editor-fields editor-fields--pair">
        {keys.map((k) => (
          <Field key={k} label={LIST_LABEL[k]} {...errorOf(m, `lists.${k}`)}>
            {(p) => (
              <textarea
                {...p}
                aria-describedby={[hintId, p['aria-describedby']].filter(Boolean).join(' ')}
                className="input input--mono pol-list"
                rows={4}
                wrap="off"
                spellCheck={false}
                autoCapitalize="off"
                autoComplete="off"
                data-ekey={`lists.${k}`}
                value={d.lists[k]}
                onChange={(e) => m.change(`lists.${k}`, { ...d, lists: { ...d.lists, [k]: e.target.value } })}
              />
            )}
          </Field>
        ))}
      </div>
    </Card>
  );
}

function focusControl(key: string) {
  const el = document.querySelector<HTMLElement>(`[data-ekey="${key}"]`);
  el?.scrollIntoView?.({ block: 'center' });
  el?.focus({ preventScroll: true });
}

/**
 * What a refused Save, or a 422, left to fix, in the page's order; a line
 * whose control is on the page focuses it, and lines about other entries
 * of the config send to Config.
 */
function Summary({ m, ref }: { m: PolicyEdit; ref: Ref<HTMLDivElement> }) {
  const keys = Object.keys(LABELS).filter((k) => m.errors[k] !== undefined);
  const plain = [m.errors.size, ...m.unplaced].filter((t) => t !== undefined);
  const count = keys.length + plain.length;
  if (count === 0) return null;
  return (
    <div className="alert alert-danger editor-summary" tabIndex={-1} ref={ref}>
      <h2 className="alert-heading h4">
        {count === 1 ? '1 problem to fix before saving' : `${count} problems to fix before saving`}
      </h2>
      <ul className="m-0">
        {keys.map((k) => {
          const text = `${LABELS[k]}: ${redactText(m.errors[k] ?? '')}`;
          return (
            <li key={k}>
              {k === 'code' && !m.isNew ? (
                text
              ) : (
                <button type="button" className="btn btn-link p-0 text-start" onClick={() => focusControl(k)}>
                  {text}
                </button>
              )}
            </li>
          );
        })}
        {plain.map((t) => (
          <li key={t}>{redactText(t)}</li>
        ))}
      </ul>
      {m.elsewhere && (
        <p className="mt-2 mb-0">
          The config has errors outside this policy. Fix them in <Link href="/config">Config</Link>, then save again.
        </p>
      )}
    </div>
  );
}

/** The stream editor's save bar for a policy: the save's error, Save, Discard changes and Cancel. */
function SaveBar({ m, saveRef }: { m: PolicyEdit; saveRef: Ref<HTMLButtonElement> }) {
  const bar = useRef<HTMLDivElement>(null);
  useSaveBarHeight(bar);
  return (
    <div className="card sticky-bottom editor-savebar" ref={bar}>
      <div className="card-body">
        {m.restored && (
          <p className="text-secondary editor-note">
            Your edits from before you were signed out are back. They are not saved yet.
          </p>
        )}
        {m.failure !== null && <Failure m={m} />}
        <div className="btn-list editor-actions">
          <Button variant="primary" busy={m.busy} onClick={m.save} ref={saveRef}>
            {m.isNew ? 'Create policy' : 'Save'}
          </Button>
          {m.dirty && (
            <Button variant="quiet" disabled={m.busy} onClick={m.discard}>
              Discard changes
            </Button>
          )}
          <Link
            href={m.isNew ? '/policies' : `/policies/${encodeURIComponent(m.draft.code)}`}
            className="btn btn-ghost-secondary"
          >
            Cancel
          </Link>
          <p className="text-secondary m-0 editor-notice" role="status">
            {m.notice}
          </p>
        </div>
      </div>
    </div>
  );
}

/**
 * Why the last save did not go: the server's message, but for the answers
 * with something to do about them. After config_changed the server takes no
 * edit until it has read the file again, so that is offered here: leaving
 * for Config would lose the draft.
 */
function Failure({ m }: { m: PolicyEdit }) {
  const [asking, setAsking] = useState(false);
  const err = m.failure;
  if (!(err instanceof ApiError)) return <ErrorBanner error={err} />;
  if (err.code === 'config_changed')
    return (
      <>
        <Alert>
          <span>The config changed on the server while saving. Your draft is kept: save again.</span>
          <span>If the server still refuses, its config file was edited on disk and must be read again first.</span>
          <Button size="sm" onClick={() => setAsking(true)}>
            Reload from disk
          </Button>
        </Alert>
        <ConfirmDialog
          open={asking}
          title="Reload the config from disk?"
          confirmLabel="Reload from disk"
          danger
          busy={m.busy}
          onConfirm={() => void m.reload().then(() => setAsking(false))}
          onCancel={() => setAsking(false)}
        >
          <p>The server reads the config file again and applies it, as the file says. Your draft here is kept.</p>
        </ConfirmDialog>
      </>
    );
  if (err.status === 413) return <ErrorBanner error="The policy is too large for the server: shorten its lists." />;
  return <ErrorBanner error={err} />;
}

function Alert({ children }: { children: ReactNode }) {
  return (
    <div className="alert alert-danger editor-alert" role="alert">
      <Icon name="warn" />
      <div className="pol-alert">{children}</div>
    </div>
  );
}

/** Save's second step: what changes, what should happen, and the write. A token secret shows as xxxxx on both sides. */
function Review({ m, review, titleRef }: { m: PolicyEdit; review: PolicyReview; titleRef: Ref<HTMLHeadingElement> }) {
  const { before, after } = review;
  const confirm = m.isNew ? 'Create policy' : 'Confirm save';
  const a = before === null ? '{}' : prettyPolicy(before);
  const b = prettyPolicy(after);
  // Kept, since no control changes them; the diff shows them on both sides.
  const unknown = Object.keys(unknownIn(after));
  // The stored secret is known only as the mask: any other value is a change.
  const endsSecret = (before?.token_secret ?? '') !== '' && after.token_secret !== before?.token_secret;
  return (
    <Card
      title={m.isNew ? 'Review the new policy' : 'Review the save'}
      className="editor-card editor-review"
      focusableTitle
      titleRef={titleRef}
    >
      <p className="editor-review-lede">{`Nothing is sent until you press ${confirm}.`}</p>
      <Block title="What changes">
        {endsSecret && after.token_secret !== undefined ? (
          <p className="m-0">The token secret changes: both sides show it as xxxxx.</p>
        ) : (
          a === b && <p className="m-0">What changes is hidden: both sides show it as xxxxx.</p>
        )}
        {unknown.length > 0 && (
          <p className="m-0">
            {unknown.length === 1
              ? `${unknown[0]} stays as it is: this console does not know it.`
              : `${unknown.join(', ')} stay as they are: this console does not know them.`}
          </p>
        )}
        <DiffView
          a={a}
          b={b}
          aLabel={m.isNew ? 'Nothing yet' : 'Stored'}
          bLabel={m.isNew ? 'To be created' : 'To be saved'}
          language="json"
        />
      </Block>
      <Block title="What should happen">
        <p className="m-0">
          It applies at once to every stream that names it: no stream restarts. HLS, DASH and DVR viewers are judged at
          their next request; HTTP-TS, RTMP, RTSP and SRT viewers the new rules refuse are disconnected within a second.
        </p>
        {endsSecret && <p className="m-0">Viewers holding tokens signed with the old secret are disconnected.</p>}
      </Block>
      <div className="btn-list editor-review-actions">
        <Button variant="primary" busy={m.busy} onClick={m.confirm}>
          {m.busy ? (m.isNew ? 'Creating…' : 'Saving…') : confirm}
        </Button>
        <Button variant="quiet" disabled={m.busy} onClick={m.back}>
          Back to edit
        </Button>
      </div>
    </Card>
  );
}

/** One part of the review: a region named by its heading. */
function Block({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section className="editor-review-block" aria-labelledby={id}>
      <h3 className="h4" id={id}>
        {title}
      </h3>
      {children}
    </section>
  );
}

/** After a 412: whose version stays. The draft is kept until one is chosen, also when this closes. */
function Conflict({ m }: { m: PolicyEdit }) {
  return (
    <Dialog
      open
      title={`Someone saved policy ${m.draft.code} after you opened it.`}
      onClose={m.closeConflict}
      footer={
        <>
          <Button onClick={m.loadTheirs} busy={m.busy}>
            Load theirs
          </Button>
          <Button variant="primary" onClick={m.overwrite} busy={m.busy}>
            Overwrite with mine
          </Button>
        </>
      }
    >
      <p>
        Overwrite with mine replaces their version with your draft. Load theirs discards your draft and shows what they
        saved.
      </p>
      {m.conflictError !== null && <ErrorBanner error={m.conflictError} />}
    </Dialog>
  );
}
