import { type JSX, type ReactNode, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { Status, Stream } from '../../api/queries';
import { useSession } from '../../api/queries';
import { readPrefs, subscribePrefs } from '../../lib/prefs';
import { MASK, redactUrl } from '../../lib/redact';
import { Button } from '../../ui/Button';
import { Card } from '../../ui/Card';
import { CopyButton } from '../../ui/CopyButton';
import { Icon, type IconName } from '../../ui/icons';
import { Segmented } from '../../ui/Segmented';
import { keyframeEvery, liveOf, segmentLength } from '../streams/config/segments';
import { Thumbnail } from '../streams/Thumbnail';
import { MintDialog, UrlTable } from '../tokens/MintDialog';
import { detectSupport } from './choose';
import { servedCodecs } from './codecs';
import { DvrStage } from './DvrStage';
import { dvrBlockedText, recordsDvr } from './dvrWindow';
import { ExternalPlay } from './ExternalPlay';
import { Player } from './Player';
import { defaultProtocol, LIVE, liveBlockedText, type ProtocolId, protocolsFor } from './protocols';
import { KIND_LABEL, mediaHost, type PlayKind, playUrls, servedOutputs } from './urls';
import { READING_POLICY, usePlaybackPolicy } from './usePlaybackPolicy';
import { usePlayToken } from './usePlayToken';
import { NEEDS_TOKEN, PLAY_PREVIEW, PREVIEW_ENDED } from './usePreviewToken';
import './play.css';

export { NEEDS_TOKEN, PLAY_PREVIEW, PREVIEW_ENDED };

const ALL_OFF = "Every output of this stream is off, so it doesn't play anywhere.";
const NO_HTTP = 'This server has no HTTP media listener (server.http.listen), so nothing plays in the page.';
const NO_URL = "None of this stream's outputs has a listener on this server, so it has no play URL.";

/**
 * A stream's player and play URLs (R-CN9, R-CN20, issue open-streamer#61),
 * at the top of its page. The Protocol choice lists only what the stream
 * serves: HLS (fMP4) first, HLS (TS), DASH and HTTP-TS in the page, then
 * RTMP, RTSP and SRT for an external player; one whose codecs this browser
 * cannot decode is left out, and when nothing is left the panel names the
 * codec. An open stream plays at once,
 * muted (Autoplay previews, on by default). A protected one never mints on
 * its own: an editor's Play preview mints a 15-minute token held by the
 * player alone, reused by every protocol of the visit; a viewer sees why it
 * can't play. A playback policy that requires a token protects a stream the
 * same way: the panel waits for the policy's first read, and a play the
 * server refuses names the policy and why (usePlaybackPolicy). Every URL
 * the page shows is redacted (token=xxxxx). The player reconnects on its own after an error, and starts again once when
 * the stream's state turns running from any other state (starting, no
 * input, backoff, or stopped and started again), without a click and
 * without a mint.
 */
export function PlayPanel({ name, resolved, status }: { name: string; resolved: Stream; status: Status }): JSX.Element {
  const session = useSession();
  const outputs = servedOutputs(resolved.outputs);
  const policy = usePlaybackPolicy(resolved.playback_policy ?? '');
  const needsToken = resolved.outputs?.play_auth === true || policy.requiresToken;
  const names = status.served !== undefined && status.served.length > 0 ? status.served : [name];
  const [chosenName, setChosenName] = useState(names[0] ?? name);
  const as = names.includes(chosenName) ? chosenName : (names[0] ?? name);
  const support = useMemo(detectSupport, []);
  const token = usePlayToken(name, needsToken);
  // Settings' Autoplay previews, heard as it changes (in this tab or another).
  const autoplay = useSyncExternalStore(subscribePrefs, () => readPrefs().autoplay);
  const [chosen, setChosen] = useState<ProtocolId | undefined>(undefined);
  // The DVR tab's last playhead, so Play again after expiry resumes there; any other tab forgets it.
  const dvrPlayhead = useRef<number | null>(null);
  // Go live replaces the button it was pressed on: focus moves to the tab it chose, not to the page.
  const protocolsRef = useRef<HTMLDivElement | null>(null);
  const [wentLive, setWentLive] = useState(0);
  useEffect(() => {
    if (wentLive > 0) protocolsRef.current?.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]')?.focus();
  }, [wentLive]);
  const [mintOpen, setMintOpen] = useState(false);
  // A stream that comes up while its page is open: the live player starts again on its own, once.
  const [cameUp, setCameUp] = useState(0);
  const lastState = useRef(status.state);
  useEffect(() => {
    const was = lastState.current;
    lastState.current = status.state;
    if (status.state === 'running' && was !== undefined && was !== 'running') setCameUp((n) => n + 1);
  }, [status.state]);

  if (session === null)
    return (
      <Card title="Play" className="play">
        <p className="page-note" aria-busy="true">
          Reading the session…
        </p>
      </Card>
    );

  if (policy.waiting)
    return (
      <Card title="Play" className="play">
        <p className="page-note" aria-busy="true">
          {READING_POLICY}
        </p>
      </Card>
    );

  const endpoints = session.endpoints;
  const pageHttps = location.protocol === 'https:';
  const host = mediaHost(session.server);
  // The stream's own name carries every rung; Play as a rung is that rung alone.
  const codecs = servedCodecs(status);
  const presentation = codecs[0] ?? null;
  const served = codecs.find((s) => s.name === as) ?? presentation;
  const list = protocolsFor({ outputs, endpoints, support, needsToken, dvr: recordsDvr(resolved), served });
  // The choice falls back to the default whenever it is no longer offered (an output turned off).
  const current = list.find((p) => p.id === chosen) ?? list.find((p) => p.id === defaultProtocol(list));
  const urlsOf = (token: string | undefined) =>
    playUrls({ host, endpoints, name: as, served: outputs, pageHttps, ...(token === undefined ? {} : { token }) });
  const listed = urlsOf(needsToken ? MASK : undefined);
  const currentUrl = current === undefined ? undefined : listed.find((u) => u.kind === current.id);

  // The live kinds served but with no engine or no codec for them here: they have no tab, so the reason shows once.
  const engineText =
    LIVE.filter((l) => outputs.includes(l.output))
      .map((l) => liveBlockedText({ id: l.id, served, support, needsToken }))
      .find((t) => t !== null) ?? null;

  if (current?.id !== 'dvr') dvrPlayhead.current = null;
  // The DVR tab: why it can't play, from what the page knows without a read (rows 1 to 5).
  const dvrBlocked =
    current?.kind === 'dvr'
      ? dvrBlockedText({
          resolved,
          needsToken,
          support,
          editor: session.role === 'editor',
          host,
          endpoints,
          pageHttps,
          presentation,
        })
      : null;
  // Said above the stage only when the stage does not say it already; over a recording that plays,
  // with the name it is about: the DVR tab plays every rung, whatever Play as says.
  const engineNote =
    engineText === null || list.length === 0 || list.some((p) => p.kind === 'live') || engineText === dvrBlocked
      ? null
      : current?.kind === 'dvr' && dvrBlocked === null
        ? `${as} live: ${engineText}`
        : engineText;
  // Go live, from a caught-up DVR tab: the default of the live tabs, when there is one.
  const goLive = defaultProtocol(list.filter((p) => p.kind === 'live'));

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
  else if (current.kind === 'dvr' && dvrBlocked !== null) stage = <Screen icon="info" text={dvrBlocked} />;
  else if (current.kind !== 'dvr' && currentUrl === undefined) stage = <Screen icon="info" text={NO_HTTP} />;
  else if (current.kind !== 'dvr' && currentUrl?.blockedReason !== undefined)
    stage = <Screen icon="lock" text={currentUrl.blockedReason} />;
  else
    switch (token.state) {
      case 'open':
      case 'ready': {
        if (current.kind === 'dvr') {
          stage = (
            <DvrStage
              key={`dvr${as}`}
              name={name}
              as={as}
              needsToken={needsToken}
              token={token.token}
              host={host}
              endpoints={endpoints}
              pageHttps={pageHttps}
              segmentSec={segmentLength(liveOf(resolved.live).segment_sec, keyframeEvery(resolved.transcode))}
              policy={policy}
              resumeAt={dvrPlayhead.current}
              onPlayhead={(ms) => {
                dvrPlayhead.current = ms;
              }}
              {...(goLive === undefined
                ? {}
                : {
                    onGoLive: () => {
                      setChosen(goLive);
                      setWentLive((n) => n + 1);
                    },
                  })}
            />
          );
          break;
        }
        const url = urlsOf(token.token).find((u) => u.kind === current.id)?.url;
        if (url === undefined || current.type === undefined) break;
        stage = (
          <Player
            key={current.id + as}
            src={{ type: current.type, url }}
            needsToken={needsToken}
            label={`Preview of ${as}`}
            bar="live"
            autoStart={token.state === 'open' ? autoplay : true}
            restartKey={cameUp}
            onStart={policy.onStart}
            onPlaying={policy.onPlaying}
            onRefused={policy.onRefused}
            refusal={policy.refusal}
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
  // usePlayToken decides who may mint: an editor, for a protected stream.
  const mayMint = token.state !== 'open' && token.state !== 'forbidden';
  const mintButton = mayMint && (
    <Button icon="tokens" onClick={() => setMintOpen(true)}>
      Mint a play token
    </Button>
  );
  const protocols = current !== undefined && (
    <div className="play-protocols" ref={protocolsRef}>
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
  // An external tab's stage already holds its URL and the token note.
  const inPage = current !== undefined && current.kind !== 'external';
  const nowLabel = current === undefined ? '' : KIND_LABEL[current.id as PlayKind];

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

        {inPage && currentUrl !== undefined && (
          <p className="play-now">
            <span className="play-now-label">{nowLabel}</span>
            <code className="url-text">{redactUrl(currentUrl.url)}</code>
            {!needsToken && <CopyButton text={currentUrl.url} label="Copy" name={`Copy the ${nowLabel} URL`} />}
          </p>
        )}

        {needsToken && listed.length > 0 && (inPage || mintButton !== false) && (
          <div className="play-token-note">
            {inPage && <p>Each URL needs a play token in place of xxxxx.</p>}
            {mintButton}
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
