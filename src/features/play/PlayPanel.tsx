import { type JSX, type ReactNode, useMemo, useState } from 'react';
import type { Status, Stream } from '../../api/queries';
import { useSession } from '../../api/queries';
import { readPrefs } from '../../lib/prefs';
import { MASK, redactUrl } from '../../lib/redact';
import { Button } from '../../ui/Button';
import { Card } from '../../ui/Card';
import { CopyButton } from '../../ui/CopyButton';
import { Icon, type IconName } from '../../ui/icons';
import { Segmented } from '../../ui/Segmented';
import { Thumbnail } from '../streams/Thumbnail';
import { MintDialog, UrlTable } from '../tokens/MintDialog';
import { chooseEngine, detectSupport, noEngineText } from './choose';
import { ExternalPlay } from './ExternalPlay';
import { Player } from './Player';
import { defaultProtocol, LIVE, type ProtocolId, protocolsFor } from './protocols';
import { KIND_LABEL, mediaHost, type PlayKind, playUrls, servedOutputs } from './urls';
import { usePlayToken } from './usePlayToken';
import { NEEDS_TOKEN, PREVIEW_ENDED } from './usePreviewToken';
import './play.css';

export { NEEDS_TOKEN, PREVIEW_ENDED };

/** The protected stream's button: it says what the click does before it does it. */
export const PLAY_PREVIEW = 'Play preview (mints a 15-min token)';
const ALL_OFF = "Every output of this stream is off, so it doesn't play anywhere.";
const NO_HTTP = 'This server has no HTTP media listener (server.http.listen), so nothing plays in the page.';
const NO_URL = "None of this stream's outputs has a listener on this server, so it has no play URL.";

/**
 * A stream's player and play URLs (R-CN9, R-CN20, issue open-streamer#61),
 * at the top of its page. The Protocol choice lists only what the stream
 * serves: HLS (fMP4) first, HLS (TS), DASH and HTTP-TS in the page, then
 * RTMP, RTSP and SRT for an external player. An open stream plays at once,
 * muted (Autoplay previews, on by default). A protected one never mints on
 * its own: an editor's Play preview mints a 15-minute token held by the
 * player alone, reused by every protocol of the visit; a viewer sees why it
 * can't play. Every URL the page shows is redacted (token=xxxxx).
 */
export function PlayPanel({ name, resolved, status }: { name: string; resolved: Stream; status: Status }): JSX.Element {
  const session = useSession();
  const outputs = servedOutputs(resolved.outputs);
  const needsToken = resolved.outputs?.play_auth === true;
  const editor = session?.role === 'editor';
  const names = status.served !== undefined && status.served.length > 0 ? status.served : [name];
  const [chosenName, setChosenName] = useState(names[0] ?? name);
  const as = names.includes(chosenName) ? chosenName : (names[0] ?? name);
  const support = useMemo(detectSupport, []);
  const token = usePlayToken(name, needsToken);
  const [chosen, setChosen] = useState<ProtocolId | undefined>(undefined);
  const [mintOpen, setMintOpen] = useState(false);
  // Try again restarts the engine on the same URL; failedOn says which run failed.
  const [retry, setRetry] = useState(0);
  const [failedOn, setFailedOn] = useState<string | null>(null);

  if (session === null)
    return (
      <Card title="Play" className="play">
        <p className="page-note" aria-busy="true">
          Reading the session…
        </p>
      </Card>
    );

  const endpoints = session.endpoints;
  const pageHttps = location.protocol === 'https:';
  const host = mediaHost(session.server);
  const list = protocolsFor({ outputs, endpoints, support, needsToken, dvr: false });
  // The choice falls back to the default whenever it is no longer offered (an output turned off).
  const current = list.find((p) => p.id === chosen) ?? list.find((p) => p.id === defaultProtocol(list));
  const urlsOf = (token: string | undefined) =>
    playUrls({ host, endpoints, name: as, served: outputs, pageHttps, ...(token === undefined ? {} : { token }) });
  const listed = urlsOf(needsToken ? MASK : undefined);
  const currentUrl = current === undefined ? undefined : listed.find((u) => u.kind === current.id);

  // The live kinds served but with no engine here: they have no tab, so the reason shows once.
  const dropped = LIVE.filter(
    (l) => outputs.includes(l.output) && chooseEngine({ type: l.type, needsToken, ...support }) === 'none',
  );
  const engineText = dropped[0] === undefined ? null : noEngineText(dropped[0].type, needsToken);
  const engineNote = engineText !== null && list.length > 0 && !list.some((p) => p.kind === 'live') ? engineText : null;

  const runKey = `${current?.id ?? ''}|${as}|${retry}`;
  const failed = failedOn === runKey;
  let playing = false;
  let stage: ReactNode;
  if (outputs.length === 0) stage = <Screen icon="info" text={ALL_OFF} />;
  else if (current === undefined) stage = <Screen icon="info" text={engineText ?? NO_URL} />;
  else if (current.kind === 'external')
    stage =
      currentUrl === undefined ? (
        <Screen icon="info" text={NO_URL} />
      ) : (
        <ExternalPlay
          kind={current.id as PlayKind}
          url={currentUrl.url}
          masked={needsToken}
          srtPassphrase={Boolean(resolved.outputs?.srt_passphrase)}
        />
      );
  else if (currentUrl === undefined) stage = <Screen icon="info" text={NO_HTTP} />;
  else if (currentUrl.blockedReason !== undefined) stage = <Screen icon="lock" text={currentUrl.blockedReason} />;
  else
    switch (token.state) {
      case 'open':
      case 'ready': {
        const url = urlsOf(token.token).find((u) => u.kind === current.id)?.url;
        if (url === undefined || current.type === undefined) break;
        playing = true;
        stage = (
          <Player
            key={current.id + as}
            src={{ type: current.type, url }}
            needsToken={needsToken}
            label={`Preview of ${as}`}
            bar="live"
            autoStart={token.state === 'open' ? readPrefs().autoplay : true}
            restartKey={retry}
            onError={() => setFailedOn(runKey)}
          />
        );
        break;
      }
      case 'idle':
        stage = (
          <div className="play-screen play-poster">
            {(resolved.thumbnail?.interval_sec ?? 0) > 0 && (
              <Thumbnail name={name} intervalSec={resolved.thumbnail?.interval_sec ?? 0} />
            )}
            <div className="play-poster-action">
              <span className="play-poster-mark" aria-hidden="true">
                <Icon name="lock" />
              </span>
              <p className="play-poster-title">{`${as} needs a play token`}</p>
              <Button variant="primary" icon="play" onClick={token.mint}>
                {PLAY_PREVIEW}
              </Button>
              <p className="play-poster-hint">
                The token lasts 15 minutes, is shown nowhere, and serves every protocol on this page.
              </p>
            </div>
          </div>
        );
        break;
      case 'forbidden':
        stage = <Screen icon="lock" text={NEEDS_TOKEN} />;
        break;
      case 'minting':
        stage = (
          <div className="play-screen">
            <p className="play-screen-text" role="status">
              <span className="spinner-border spinner-border-sm" aria-hidden="true" />
              Minting a preview token…
            </p>
          </div>
        );
        break;
      case 'expired':
        stage = (
          <div className="play-screen">
            <div className="play-screen-text" role="status">
              <p>{PREVIEW_ENDED}</p>
              <Button variant="primary" icon="play" onClick={token.mint}>
                Play again
              </Button>
            </div>
          </div>
        );
        break;
      case 'error':
        stage = (
          <div className="play-screen">
            <div className="play-screen-text">
              <p className="player-error" role="alert">
                <Icon name="warn" />
                <span>{token.error}</span>
              </p>
              <Button onClick={token.mint}>Try again</Button>
            </div>
          </div>
        );
        break;
    }

  if (stage === undefined) stage = <Screen icon="info" text={NO_HTTP} />;

  const state = status.state;
  const mintButton = needsToken && editor && (
    <Button icon="tokens" onClick={() => setMintOpen(true)}>
      Mint a play token
    </Button>
  );
  const protocols = current !== undefined && (
    <div className="play-protocols">
      <Segmented<ProtocolId>
        label="Protocol"
        options={list.map((p) => ({ value: p.id, label: p.label }))}
        value={current.id}
        onChange={setChosen}
      />
    </div>
  );
  const playAs = names.length > 1 && (
    <label className="play-as">
      <span>Play as</span>
      <select className="form-select form-select-sm mono" value={as} onChange={(e) => setChosenName(e.target.value)}>
        {names.map((n) => (
          <option key={n} value={n}>
            {n}
          </option>
        ))}
      </select>
    </label>
  );
  const head =
    protocols !== false || playAs !== false ? (
      <div className="play-head">
        {protocols}
        {playAs}
      </div>
    ) : undefined;
  const tokenNote = needsToken && listed.length > 0;
  const side = (playing && currentUrl !== undefined && current !== undefined) || tokenNote;

  return (
    <Card title="Play" className="play" actions={head}>
      {state !== undefined && state !== 'running' && outputs.length > 0 && (
        <p className="play-idle-note">
          <Icon name="info" />
          <span>{`${name} isn't running (${state.replace('_', ' ')}), so a preview shows nothing until it is.`}</span>
        </p>
      )}

      {engineNote !== null && (
        <p className="play-engine-note" role="note">
          <Icon name="info" />
          <span>{engineNote}</span>
        </p>
      )}

      <div className="play-main">
        <div className="play-stage">{stage}</div>
        {side && (
          <div className="play-side">
            {playing && currentUrl !== undefined && current !== undefined && (
              <div className="play-now">
                <span className="play-side-title">Playing now</span>
                <span className="play-now-label">{KIND_LABEL[current.id as PlayKind]}</span>
                <code className="url-text">{redactUrl(currentUrl.url)}</code>
                {!needsToken && (
                  <CopyButton
                    text={currentUrl.url}
                    label="Copy"
                    name={`Copy the ${KIND_LABEL[current.id as PlayKind]} URL`}
                  />
                )}
                {failed && (
                  <Button size="sm" icon="refresh" onClick={() => setRetry((r) => r + 1)}>
                    Try again
                  </Button>
                )}
              </div>
            )}

            {tokenNote && (
              <div className="play-token-note">
                {current?.kind !== 'external' && <p>Each URL needs a play token in place of xxxxx.</p>}
                {mintButton}
              </div>
            )}
          </div>
        )}
      </div>

      {listed.length > 0 && (
        <details className="play-urls">
          <summary>All play URLs</summary>
          <UrlTable caption={`Play URLs of ${as}`} urls={listed} copy={!needsToken} />
        </details>
      )}
      <MintDialog open={mintOpen} onClose={() => setMintOpen(false)} stream={name} outputs={outputs} />
    </Card>
  );
}

/** A stage with no player: a dark 16:9 screen with why. */
function Screen({ icon, text }: { icon: IconName; text: string }) {
  return (
    <div className="play-screen">
      <p className="player-note play-screen-text">
        <Icon name={icon} />
        <span>{text}</span>
      </p>
    </div>
  );
}
