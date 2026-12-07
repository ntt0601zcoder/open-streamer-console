import { type JSX, useId, useMemo, useState } from 'react';
import type { Status, Stream } from '../../api/queries';
import { useSession } from '../../api/queries';
import { MASK, redactUrl } from '../../lib/redact';
import { Button } from '../../ui/Button';
import { Icon } from '../../ui/icons';
import { MintDialog, UrlTable } from '../tokens/MintDialog';
import { chooseEngine, detectSupport, noEngineText } from './choose';
import { Player } from './Player';
import { type Endpoints, KIND_LABEL, mediaHost, type OutputName, playUrls, servedOutputs } from './urls';
import { NEEDS_TOKEN, PREVIEW_ENDED, usePreviewToken } from './usePreviewToken';
import './play.css';

export { NEEDS_TOKEN, PREVIEW_ENDED };

/** The kinds a browser plays in the page, in the order offered: the CMAF master first (ABR, languages). */
type InPage = 'hls-fmp4' | 'hls-ts' | 'dash';
const IN_PAGE: { kind: InPage; output: OutputName; type: 'hls' | 'dash' }[] = [
  { kind: 'hls-fmp4', output: 'hls', type: 'hls' },
  { kind: 'hls-ts', output: 'hls', type: 'hls' },
  { kind: 'dash', output: 'dash', type: 'dash' },
];

const NO_HTTP = 'This server has no HTTP media listener (server.http.listen), so nothing plays in the page.';

/**
 * A stream's preview and play URLs (R-CN9, R-CN20). An open stream plays
 * at once. A protected one (outputs.play_auth) needs a token: an editor's
 * Play mints a 15-minute preview token held by the player alone; a viewer
 * sees why it cannot play. The URL list of a protected stream shows where
 * the token goes (token=xxxxx), never one; an editor mints a shareable
 * one from here.
 */
export function PlayPanel({ name, resolved, status }: { name: string; resolved: Stream; status: Status }): JSX.Element {
  const session = useSession();
  const headingId = useId();
  const formatName = useId();
  const outputs = servedOutputs(resolved.outputs);
  const needsToken = resolved.outputs?.play_auth === true;
  const editor = session?.role === 'editor';
  const names = status.served !== undefined && status.served.length > 0 ? status.served : [name];
  const [chosenName, setChosenName] = useState(names[0] ?? name);
  const as = names.includes(chosenName) ? chosenName : (names[0] ?? name);
  const support = useMemo(detectSupport, []);
  // The formats the stream serves, then those this browser can play: a format with no
  // engine is never offered, so a choice can't strand the panel on it, and it never mints.
  const served = IN_PAGE.filter((k) => outputs.includes(k.output));
  const offered = served.filter((k) => chooseEngine({ type: k.type, needsToken, ...support }) !== 'none');
  const [chosenKind, setChosenKind] = useState<InPage | undefined>(offered[0]?.kind);
  const current = offered.find((k) => k.kind === chosenKind) ?? offered[0];
  // 0 while stopped; each Play takes the next number, so Play again remounts (and mints anew).
  const [run, setRun] = useState(0);
  const [mintOpen, setMintOpen] = useState(false);

  if (session === null) return <section className="play" aria-labelledby={headingId} />;

  const host = mediaHost(session.server);
  const pageHttps = location.protocol === 'https:';
  const endpoints = session.endpoints;
  const listed = playUrls({
    host,
    endpoints,
    name: as,
    served: outputs,
    pageHttps,
    ...(needsToken ? { token: MASK } : {}),
  });
  const currentUrl = current === undefined ? undefined : listed.find((u) => u.kind === current.kind);

  let blocked: string | null = null;
  if (outputs.length === 0) blocked = "Every output of this stream is off, so it doesn't play anywhere.";
  else if (served.length === 0)
    blocked =
      "HLS and DASH are off for this stream, so it can't play in the page. Use a URL below in an external player.";
  else if (needsToken && !editor) blocked = NEEDS_TOKEN;
  // No format this browser can play: say why before any Play, so no token is minted for nothing.
  else if (current === undefined)
    blocked = noEngineText(served.some((k) => k.type === 'hls') ? 'hls' : 'dash', needsToken);
  else if (currentUrl === undefined) blocked = NO_HTTP;
  else if (currentUrl.blockedReason !== undefined) blocked = currentUrl.blockedReason;

  const state = status.state;
  return (
    <section className="play" aria-labelledby={headingId}>
      <div className="play-head">
        <h2 id={headingId}>Play</h2>
        {names.length > 1 && (
          <label className="play-as">
            <span>Play as</span>
            <select className="input input--mono" value={as} onChange={(e) => setChosenName(e.target.value)}>
              {names.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {state !== undefined && state !== 'running' && outputs.length > 0 && (
        <p className="page-note">{`${name} isn't running (${state.replace('_', ' ')}), so a preview shows nothing until it is.`}</p>
      )}

      <div className="play-stage">
        {blocked !== null || current === undefined ? (
          <p className="player-note">
            <Icon name="info" />
            <span>{blocked}</span>
          </p>
        ) : (
          <>
            <div className="play-controls">
              {offered.length > 1 && (
                <fieldset className="play-format">
                  <legend className="visually-hidden">Format</legend>
                  {offered.map((k) => (
                    <label key={k.kind} className="radio">
                      <input
                        type="radio"
                        name={formatName}
                        value={k.kind}
                        checked={current.kind === k.kind}
                        onChange={() => setChosenKind(k.kind)}
                      />
                      {KIND_LABEL[k.kind]}
                    </label>
                  ))}
                </fieldset>
              )}
              {run === 0 ? (
                <Button variant="primary" onClick={() => setRun((r) => r + 1)}>
                  Play
                </Button>
              ) : (
                <Button onClick={() => setRun(0)}>Stop</Button>
              )}
            </div>
            {run > 0 && (
              <Preview
                key={run}
                name={name}
                as={as}
                type={current.type}
                kind={current.kind}
                needsToken={needsToken}
                host={host}
                endpoints={endpoints}
                pageHttps={pageHttps}
                onReplay={() => setRun((r) => r + 1)}
              />
            )}
          </>
        )}
      </div>

      {listed.length > 0 && (
        <>
          <UrlTable caption={`Play URLs of ${as}`} urls={listed} copy={!needsToken} />
          {needsToken && (
            <div className="play-token-note">
              <p className="page-note">Each URL needs a play token in place of xxxxx.</p>
              {editor && (
                <Button icon="tokens" onClick={() => setMintOpen(true)}>
                  Mint a play token
                </Button>
              )}
            </div>
          )}
        </>
      )}
      <MintDialog open={mintOpen} onClose={() => setMintOpen(false)} stream={name} outputs={outputs} />
    </section>
  );
}

/**
 * One preview run. For a protected stream it mints its own token
 * (usePreviewToken), which never leaves this component and its Player; the
 * page shows the URL redacted. At expiry it stops the player.
 */
function Preview(p: {
  name: string;
  as: string;
  type: 'hls' | 'dash';
  kind: InPage;
  needsToken: boolean;
  host: string;
  endpoints: Endpoints;
  pageHttps: boolean;
  onReplay(): void;
}) {
  const t = usePreviewToken(p.name, p.needsToken);
  const [failed, setFailed] = useState(false);

  if (p.needsToken && t.error !== undefined) {
    return (
      <p className="player-error" role="alert">
        <Icon name="warn" />
        <span>{t.error}</span>
      </p>
    );
  }
  if (p.needsToken && t.expired) {
    return (
      <div className="play-ended" role="status">
        <p>{PREVIEW_ENDED}</p>
        <Button variant="primary" onClick={p.onReplay}>
          Play again
        </Button>
      </div>
    );
  }
  if (p.needsToken && t.token === undefined) {
    return (
      <p className="page-note" role="status">
        Minting a preview token…
      </p>
    );
  }
  const url = playUrls({
    host: p.host,
    endpoints: p.endpoints,
    name: p.as,
    served: [p.type],
    pageHttps: p.pageHttps,
    ...(t.token === undefined ? {} : { token: t.token }),
  }).find((u) => u.kind === p.kind)?.url;
  if (url === undefined) return null;
  return (
    <div className="play-preview">
      <Player
        src={{ type: p.type, url }}
        needsToken={p.needsToken}
        label={`Preview of ${p.as}`}
        onError={() => setFailed(true)}
      />
      <p className="play-now">
        <span>{failed ? 'Stopped:' : 'Playing'}</span> <code className="url-text">{redactUrl(url)}</code>
      </p>
      {p.needsToken && <p className="field-hint">The preview's token lasts 15 minutes and is shown nowhere.</p>}
      {failed && <Button onClick={p.onReplay}>Play again</Button>}
    </div>
  );
}
