import { type FormEvent, type JSX, useEffect, useId, useRef, useState } from 'react';
import { useSession } from '../../api/queries';
import { canOf } from '../../app/useCan';
import { Button } from '../../ui/Button';
import { CopyButton } from '../../ui/CopyButton';
import { Dialog } from '../../ui/Dialog';
import { Field } from '../../ui/Field';
import { formatDateTime } from '../../ui/format';
import { Icon } from '../../ui/icons';
import { TableScroll } from '../../ui/TableScroll';
import { ALL_OUTPUTS, KIND_LABEL, mediaHost, playUrls, publishUrls } from '../play/urls';
import { checkMint, MAX_TTL_SEC, type MintAction, mintErrorText, mintToken, TEXT } from './mint';
import './mint.css';

const DEFAULT_TTL_SEC = 3600;

interface Result {
  token: string;
  expiresAt: Date;
  action: MintAction;
  stream: string;
}

/**
 * Mints a play or a publish token in a modal (R-CN9). The token lives in
 * the panel's state only: closing the dialog unmounts it (Dialog renders
 * nothing while closed), and with it the token.
 */
export function MintDialog(p: {
  open: boolean;
  onClose(): void;
  stream?: string;
  /** stream's outputs that are on (servedOutputs), when the opener knows them: the play URLs list only those. */
  outputs?: string[];
}): JSX.Element {
  return (
    <Dialog open={p.open} onClose={p.onClose} title="Mint a token">
      <MintPanel
        {...(p.stream === undefined ? {} : { stream: p.stream })}
        {...(p.outputs === undefined ? {} : { outputs: p.outputs })}
        onDone={p.onClose}
      />
    </Dialog>
  );
}

/**
 * The mint form and its one-time result. The Tokens page shows it inline;
 * MintDialog shows it in a modal. Done calls onDone, or, without one,
 * clears the result back to the form. Unmounting drops the token and
 * cancels a mint still waiting.
 */
export function MintPanel({
  stream: initial,
  outputs,
  onDone,
}: {
  stream?: string;
  /** initial's outputs that are on; without them (or for another stream) every output is listed. */
  outputs?: string[];
  onDone?(): void;
}) {
  const session = useSession();
  const can = canOf(session?.role);
  const list = session?.streams ?? null;
  // The stream the dialog was opened for, when the user's mint list leaves it out: the
  // select then starts empty and says why, rather than quietly picking another stream.
  const outside = initial !== undefined && list !== null && list.length > 0 && !list.includes(initial);
  const [stream, setStream] = useState(() => {
    if (list === null || list.length === 0) return initial ?? '';
    if (initial === undefined) return list[0] ?? '';
    return list.includes(initial) ? initial : '';
  });
  const [action, setAction] = useState<MintAction>('play');
  const [ttl, setTtl] = useState(String(DEFAULT_TTL_SEC));
  const [id, setId] = useState('');
  const [errors, setErrors] = useState<Partial<Record<'stream' | 'ttl' | 'id', string>>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const inflight = useRef<AbortController | null>(null);
  const form = useRef<HTMLFormElement>(null);
  const back = useRef(false);
  const [focusInvalid, setFocusInvalid] = useState(false);
  const actionName = useId();

  useEffect(() => () => inflight.current?.abort(), []);

  // A refused submit moves focus to the first field in error, which names it (R-CN16).
  useEffect(() => {
    if (!focusInvalid) return;
    setFocusInvalid(false);
    form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [focusInvalid]);

  // Back from a result, focus returns to the form's first field rather than the page.
  useEffect(() => {
    if (result !== null || !back.current) return;
    back.current = false;
    form.current?.querySelector<HTMLElement>('input, select')?.focus();
  }, [result]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const chosen: MintAction = can.mintPublish ? action : 'play';
    const input = { stream: stream.trim(), action: chosen, ttlSec: Number(ttl), id: id.trim() };
    const found = checkMint(input);
    // The select has no name to type: it asks for a choice.
    if (found.stream === TEXT.noName && list !== null && list.length > 0) found.stream = TEXT.choose;
    setErrors(found);
    setFailure(null);
    if (Object.keys(found).length > 0) {
      setFocusInvalid(true);
      return;
    }
    const ac = new AbortController();
    inflight.current = ac;
    setBusy(true);
    try {
      const body = { action: chosen, ttl_sec: input.ttlSec, ...(input.id === '' ? {} : { id: input.id }) };
      const m = await mintToken(input.stream, body, ac.signal);
      if (ac.signal.aborted) return;
      setResult({ token: m.token, expiresAt: m.expiresAt, action: chosen, stream: input.stream });
    } catch (err) {
      if (ac.signal.aborted) return;
      setFailure(mintErrorText(err, chosen, input.stream, session?.role));
    } finally {
      if (!ac.signal.aborted) setBusy(false);
      inflight.current = null;
    }
  };

  if (session === null) return null;

  if (result !== null) {
    return (
      <MintResult
        result={result}
        served={outputs !== undefined && result.stream === initial ? outputs : [...ALL_OUTPUTS]}
        onAnother={() => {
          back.current = true;
          setResult(null);
        }}
        onDone={() => {
          back.current = onDone === undefined;
          setResult(null);
          onDone?.();
        }}
      />
    );
  }

  return (
    <form ref={form} className="mint-form" onSubmit={(e) => void submit(e)} noValidate>
      {list !== null && list.length > 0 ? (
        <Field
          label="Stream"
          {...(outside && stream === ''
            ? { hint: `You can't mint for ${initial}: it isn't one of your streams. Choose one of yours.` }
            : {})}
          {...(errors.stream === undefined ? {} : { error: errors.stream })}
        >
          {(f) => (
            <select {...f} className="input input--mono" value={stream} onChange={(e) => setStream(e.target.value)}>
              {stream === '' && (
                <option value="" disabled>
                  Choose a stream
                </option>
              )}
              {list.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          )}
        </Field>
      ) : (
        <Field
          label="Stream"
          hint="A stream of the config, a runtime stream, or a name a template prefix makes."
          {...(errors.stream === undefined ? {} : { error: errors.stream })}
        >
          {(f) => (
            <input
              {...f}
              className="input input--mono"
              value={stream}
              onChange={(e) => setStream(e.target.value)}
              autoComplete="off"
              spellCheck={false}
              autoCapitalize="none"
            />
          )}
        </Field>
      )}
      {can.mintPublish && (
        <fieldset className="mint-actions">
          <legend className="field-label">Token for</legend>
          <div className="radios">
            <label className="radio">
              <input
                type="radio"
                name={actionName}
                value="play"
                checked={action === 'play'}
                onChange={() => setAction('play')}
              />
              Play
            </label>
            <label className="radio">
              <input
                type="radio"
                name={actionName}
                value="publish"
                checked={action === 'publish'}
                onChange={() => setAction('publish')}
              />
              Publish
            </label>
          </div>
          {action === 'publish' && (
            <p className="field-hint">
              For an encoder: a stream with a publish:// input, or a name a template prefix with publish_auth makes.
            </p>
          )}
        </fieldset>
      )}
      <div className="mint-row">
        <Field
          label="Lifetime (seconds)"
          hint={`1 to ${MAX_TTL_SEC} (24 h). The server's sessions.max_token_ttl_sec can be lower.`}
          {...(errors.ttl === undefined ? {} : { error: errors.ttl })}
        >
          {(f) => (
            <input
              {...f}
              className="input input--mono mint-ttl"
              type="number"
              inputMode="numeric"
              min={1}
              max={MAX_TTL_SEC}
              step={1}
              value={ttl}
              onChange={(e) => setTtl(e.target.value)}
            />
          )}
        </Field>
        <Field
          label="ID (optional)"
          hint="Shown as the session's token ID: who this token is for."
          {...(errors.id === undefined ? {} : { error: errors.id })}
        >
          {(f) => (
            <input
              {...f}
              className="input input--mono"
              value={id}
              maxLength={64}
              onChange={(e) => setId(e.target.value)}
              autoComplete="off"
              spellCheck={false}
              autoCapitalize="none"
            />
          )}
        </Field>
      </div>
      {failure !== null && (
        <div className="banner" data-tone="error" role="alert">
          <Icon name="warn" />
          <div className="banner-body">
            <p>{failure}</p>
          </div>
        </div>
      )}
      <div className="mint-buttons">
        <Button type="submit" variant="primary" icon="tokens" busy={busy}>
          Mint
        </Button>
        {onDone !== undefined && <Button onClick={onDone}>Cancel</Button>}
      </div>
    </form>
  );
}

/** The token, once, with R-CN9's warning and the URLs built from it. */
function MintResult({
  result,
  served,
  onAnother,
  onDone,
}: {
  result: Result;
  served: string[];
  onAnother(): void;
  onDone(): void;
}) {
  const session = useSession();
  const tokenId = useId();
  const warning = useRef<HTMLDivElement>(null);
  // The Mint button that had focus is gone: the warning takes it, so it is read first.
  useEffect(() => warning.current?.focus(), []);
  if (session === null) return null;
  const host = mediaHost(session.server);
  const pageHttps = location.protocol === 'https:';
  const { token, stream, action } = result;
  const urls =
    action === 'play'
      ? // An external player is no browser, so a cleartext URL is not blocked here.
        playUrls({ host, endpoints: session.endpoints, name: stream, served, token, pageHttps }).map((u) => ({
          kind: u.kind,
          url: u.url,
        }))
      : publishUrls({ host, endpoints: session.endpoints, name: stream, token });

  return (
    <div className="mint-result">
      <div className="banner mint-warning" data-tone="warn" ref={warning} tabIndex={-1}>
        <Icon name="warn" />
        <div className="banner-body">
          <p>
            {`Copy it now: it won't be shown again. Anyone with it can ${action} ${stream} until ${formatDateTime(result.expiresAt)}.`}
          </p>
        </div>
      </div>
      <div className="mint-token">
        <span className="field-label" id={`${tokenId}-label`}>
          {action === 'play' ? 'Play token' : 'Publish token'} for <code>{stream}</code>
        </span>
        <code className="mint-token-text" id={tokenId}>
          {token}
        </code>
        <CopyButton text={token} label="Copy token" selectId={tokenId} />
      </div>
      {urls.length > 0 ? (
        <UrlTable caption={action === 'play' ? 'Play URLs' : 'Publish URLs'} urls={urls} />
      ) : (
        <p className="page-note">
          {action === 'play'
            ? served.length === 0
              ? `Every output of ${stream} is off, so it plays nowhere yet.`
              : 'This server has no media listener on, so there is no URL to play.'
            : 'This server has no RTMP, SRT or RTSP listener on, so there is nowhere to publish.'}
        </p>
      )}
      {action === 'publish' && (
        <p className="field-hint">
          A name a template prefix makes publishes at its path instead: <code>cams-cam1</code> at <code>cams/cam1</code>
          .
        </p>
      )}
      <div className="mint-buttons">
        <Button variant="primary" onClick={onDone}>
          Done
        </Button>
        <Button onClick={onAnother}>Mint another</Button>
      </div>
    </div>
  );
}

/** A caption, then one row per URL: what it is, the URL, and Copy. */
export function UrlTable({
  caption,
  urls,
  copy = true,
}: {
  caption: string;
  urls: { kind: keyof typeof KIND_LABEL; url: string; blockedReason?: string }[];
  copy?: boolean;
}) {
  return (
    <TableScroll label={caption} className="table-wrap url-table">
      <table className="table">
        <caption className="table-caption">{caption}</caption>
        <thead>
          <tr>
            <th scope="col">Output</th>
            <th scope="col">URL</th>
            {copy && (
              <th scope="col">
                <span className="visually-hidden">Copy</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {urls.map((u) => (
            <tr key={u.kind}>
              <th scope="row">{KIND_LABEL[u.kind]}</th>
              <td>
                <code className="url-text">{u.url}</code>
                {u.blockedReason !== undefined && <p className="url-blocked">{u.blockedReason}</p>}
              </td>
              {copy && (
                <td className="url-copy">
                  <CopyButton text={u.url} label="Copy" name={`Copy the ${KIND_LABEL[u.kind]} URL`} />
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </TableScroll>
  );
}
