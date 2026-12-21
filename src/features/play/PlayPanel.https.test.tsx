// @vitest-environment-options {"url": "https://console.example/console/"}
import { screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Stream } from '../../api/queries';
import { type ServerChoice, signOut } from '../../api/session';
import { renderUi, signInAs } from '../../test/render';
import { status as statusOf } from '../../test/streams';
import { PlayPanel } from './PlayPanel';
import { HTTPS_MISSING } from './urls';

vi.mock('./Player', () => ({ Player: () => <div data-testid="player" /> }));

const EDGE: ServerChoice = { name: 'Edge', url: 'https://edge.example:8443', sameOrigin: false, kind: 'listed' };
const resolved: Stream = { name: 'cam1', outputs: { hls: true, rtmp: true } };
const status = statusOf('cam1');

beforeEach(() => vi.stubGlobal('MediaSource', vi.fn()));
afterEach(() => {
  vi.unstubAllGlobals();
  signOut('user');
});

describe('PlayPanel on an https page', () => {
  it('mixed content explains, in the stage and on each row', async () => {
    await signInAs('editor', EDGE, { endpoints: { http: 8080, rtmp: 19350, rtmp_app: 'live' } });
    renderUi(<PlayPanel name="cam1" resolved={resolved} status={status} />);
    // In place of the player, and on each blocked row.
    expect(document.querySelector('.play-stage')).toHaveTextContent(HTTPS_MISSING);
    expect(screen.getAllByText(HTTPS_MISSING).length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByTestId('player')).toBeNull();
    expect(screen.queryByRole('button', { name: /Play/ })).toBeNull();
    // RTMP is not played by the browser, so nothing blocks it.
    expect(screen.getByText('rtmp://edge.example:19350/live/cam1')).toBeInTheDocument();
  });

  it('plays over the HTTPS media listener when there is one', async () => {
    await signInAs('editor', EDGE, { endpoints: { http: 8080, https: 8444 } });
    renderUi(<PlayPanel name="cam1" resolved={resolved} status={status} />);
    expect(screen.queryByText(HTTPS_MISSING)).toBeNull();
    expect(screen.getByTestId('player')).toBeInTheDocument();
    // Below the player and in the table.
    expect(screen.getAllByText('https://edge.example:8444/live/cam1/cmaf/master.m3u8')).toHaveLength(2);
  });
});
