import type { JSX } from 'react';
import { CopyButton } from '../../ui/CopyButton';
import { Icon } from '../../ui/icons';
import { KIND_LABEL, type PlayKind } from './urls';

/**
 * An external protocol's tab (RTMP, RTSP, SRT): a browser can't play
 * these, so the stage holds the URL and how to open it in ffplay or VLC,
 * and no <video>. A protected stream's URL is masked (token=xxxxx) and has
 * no Copy. An SRT passphrase is only ever named, never shown: the API
 * sends it as xxxxx, and the console doesn't read it.
 */
export function ExternalPlay(p: { kind: PlayKind; url: string; masked: boolean; srtPassphrase: boolean }): JSX.Element {
  const label = KIND_LABEL[p.kind];
  return (
    <div className="external-play">
      <div className="external-play-head">
        <span className="external-play-mark" aria-hidden="true">
          <Icon name="external" />
        </span>
        <div>
          <p className="external-play-title">{`${label} plays in an external player`}</p>
          <p className="external-play-sub">Browsers can't open this protocol, so nothing plays on this page.</p>
        </div>
      </div>
      <div className="external-play-url">
        <code className="url-text">{p.url}</code>
        {!p.masked && <CopyButton text={p.url} label="Copy" name={`Copy the ${label} URL`} />}
      </div>
      <p className="external-play-hint">
        Play it in an external player: <code>{`ffplay "${p.url}"`}</code>, or VLC's Media → Open Network Stream.
      </p>
      {p.masked && <p className="external-play-hint">Each URL needs a play token in place of xxxxx.</p>}
      {p.kind === 'srt' && p.srtPassphrase && (
        <p className="external-play-hint">
          This stream's SRT output needs its passphrase: add passphrase=&lt;passphrase&gt; to the URL's query for
          ffplay, or set it in VLC's SRT options.
        </p>
      )}
    </div>
  );
}
