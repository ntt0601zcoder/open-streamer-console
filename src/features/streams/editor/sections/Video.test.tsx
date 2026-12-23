import { screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Stream } from '../../../../api/queries';
import { signOut } from '../../../../api/session';
import { findReview, openEditor, saveAndConfirm } from '../../../../test/editor';
import { REBUILD_LINE } from '../review';
import { KEYFRAME_HINT, segmentHint, VIDEO_PASSES } from './Video';

vi.mock('../../../../ui/CodeEditor', () => import('../../../../test/editorMocks').then((m) => m.codeEditor));
vi.mock('../../../../ui/DiffView', () => import('../../../../test/editorMocks').then((m) => m.diffView));

afterEach(() => {
  signOut('user');
  history.replaceState(null, '', location.pathname);
});

type Transcode = NonNullable<Stream['transcode']>;

const hd = { label: 'hd', height: 1080, bitrate_kbps: 4500 };
const copy = { label: 'src', copy: true };
const REASON = "A copy rendition keeps the source's keys: remove it, or set 0.";
const NOTE =
  'This server is older than v2.0.1: codec, size, frame rate and video settings arrive with Open Streamer v2.0.1.';

const card = () => screen.getByRole('region', { name: 'Transcoder' });
const deinterlace = () => within(card()).getByRole('combobox', { name: 'Deinterlace' }) as HTMLSelectElement;
const interval = () => within(card()).getByRole('textbox', { name: 'Key frame every' }) as HTMLInputElement;
const openOwn = (transcode: Transcode, old = false) => {
  const s: Stream = { name: 'cam1', inputs: [{ url: 'rtsp://cam.example/1' }], transcode };
  return openEditor({ raw: s, resolved: s, old });
};

describe('the video settings', { timeout: 20_000 }, () => {
  it('both fields save, and the review says the transcoder restarts', async () => {
    const { srv, u } = await openOwn({ renditions: [hd] });
    expect([...deinterlace().options].map((o) => o.textContent)).toEqual([
      'Off (progressive, default)',
      'Auto (detect)',
      'Top field first',
      'Bottom field first',
    ]);
    expect(interval()).toHaveAccessibleDescription(`seconds ${KEYFRAME_HINT} ${segmentHint(0, 2)}`);
    await u.selectOptions(deinterlace(), 'tff');
    await u.type(interval(), '4');
    expect(interval()).toHaveAccessibleDescription(
      expect.stringContaining('with a segment length of 2 s, each lasts 4 s.'),
    );
    const r = await saveAndConfirm(u);
    expect(r).toHaveTextContent('Deinterlace: Off (default) → Top field first');
    expect(r).toHaveTextContent("Key frame every: Follows the source's key frames → 4 s");
    expect(r).toHaveTextContent(REBUILD_LINE);
    await waitFor(() => expect(srv.puts).toHaveLength(1));
    expect(srv.puts[0]?.body.transcode).toEqual({
      renditions: [hd],
      video: { deinterlace: 'tff', keyframe_interval_sec: 4 },
    });
  });

  it('the interval is disabled with a copy rung, with the reason', async () => {
    await openOwn({ renditions: [hd, copy], video: { deinterlace: 'auto' } });
    expect(interval()).toBeDisabled();
    expect(interval()).toHaveAccessibleDescription(`seconds ${REASON} ${segmentHint(0, 2)}`);
    expect(deinterlace()).toBeEnabled();
    expect(deinterlace()).toHaveValue('auto');
  });

  it('an interval held beside a copy rung can be cleared: Save points at it, and it closes once left', async () => {
    const { srv, u } = await openOwn({ renditions: [hd, copy], video: { keyframe_interval_sec: 2 } });
    expect(interval()).toBeEnabled();
    await u.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByRole('heading', { name: '1 problem to fix before saving' });
    expect(interval()).toHaveAttribute('aria-invalid', 'true');
    expect(interval()).toHaveAccessibleDescription(expect.stringContaining(REASON));
    await u.click(screen.getByRole('button', { name: /Transcoder: Key frame every/ }));
    expect(interval()).toHaveFocus();
    await u.clear(interval());
    expect(interval()).toBeEnabled();
    expect(interval()).toHaveFocus();
    await u.tab();
    expect(interval()).toBeDisabled();
    await saveAndConfirm(u);
    await waitFor(() => expect(srv.puts).toHaveLength(1));
    expect(srv.puts[0]?.body.transcode).toEqual({ renditions: [hd, copy] });
  });

  it('the section inherits like every unit', async () => {
    const raw: Stream = { name: 'cam1', template: 'cams', inputs: [{ url: 'x' }] };
    const resolved: Stream = {
      ...raw,
      transcode: { renditions: [hd], video: { deinterlace: 'auto', keyframe_interval_sec: 2 } },
    };
    const { srv, u } = await openEditor({ raw, resolved });
    expect(card()).toHaveTextContent('Video: inherited from cams');
    expect(deinterlace()).toHaveValue('auto');
    expect(interval()).toHaveValue('2');
    // The first edit takes the whole unit; the ladder stays the template's.
    await u.selectOptions(deinterlace(), '');
    expect(card()).toHaveTextContent('Video: stops inheriting from cams when saved');
    expect(interval()).toHaveValue('2');
    await u.click(within(card()).getByRole('button', { name: 'Reset to template (Video)' }));
    expect(deinterlace()).toHaveValue('auto');
    await u.selectOptions(deinterlace(), '');
    await u.clear(interval());
    await u.click(screen.getByRole('button', { name: 'Save' }));
    expect(await findReview()).toHaveTextContent(
      'This stream will stop inheriting transcode.video from template cams.',
    );
    await u.click(screen.getByRole('button', { name: 'Confirm save' }));
    await waitFor(() => expect(srv.puts).toHaveLength(1));
    expect(srv.puts[0]?.body.transcode).toEqual({ video: {} });
  });

  it('without a ladder there is nothing to set; settings left behind are refused, and can be turned off', async () => {
    const { u } = await openOwn({ renditions: [hd], video: { deinterlace: 'auto' } });
    await u.click(screen.getByRole('button', { name: 'Remove rendition 1' }));
    await u.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByRole('heading', { name: '1 problem to fix before saving' });
    expect(card()).toHaveTextContent('Video settings need a ladder: add a rendition, or turn them off.');
    await u.selectOptions(deinterlace(), '');
    expect(deinterlace()).toHaveFocus();
    await u.click(screen.getByRole('button', { name: 'Save' }));
    await findReview();
  });

  it('a stream with no transcoder says its pictures pass as they come', async () => {
    await openOwn({});
    expect(card()).toHaveTextContent(VIDEO_PASSES);
    expect(within(card()).queryByRole('combobox', { name: 'Deinterlace' })).toBeNull();
  });

  it('AV1 beside HTTP-TS is refused on the codec; beside HLS the review notes the fMP4 form', async () => {
    const s: Stream = {
      name: 'cam1',
      inputs: [{ url: 'x' }],
      outputs: { hls: true, httpts: true },
      transcode: { renditions: [hd] },
    };
    const { u } = await openEditor({ raw: s, resolved: s });
    await u.selectOptions(within(card()).getByRole('combobox', { name: 'Codec' }), 'av1');
    await u.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByRole('heading', { name: '1 problem to fix before saving' });
    expect(within(card()).getByRole('combobox', { name: 'Codec' })).toHaveAccessibleDescription(
      'AV1 cannot go out on HTTP-TS: turn those outputs off, or choose H.264 or H.265.',
    );
    await u.click(screen.getByRole('checkbox', { name: 'HTTP-TS' }));
    await u.click(screen.getByRole('button', { name: 'Save' }));
    const checks = within(await findReview()).getByRole('region', { name: 'Check these' });
    expect(checks).toHaveTextContent('AV1 renditions are served only as fMP4 (cmaf/)');
  });

  it('an older server: no Video section, and the one note', async () => {
    const { srv, u } = await openOwn({ renditions: [hd] }, true);
    expect(await screen.findAllByText(NOTE)).toHaveLength(1);
    expect(within(card()).queryByRole('combobox', { name: 'Deinterlace' })).toBeNull();
    expect(within(card()).queryByRole('textbox', { name: 'Key frame every' })).toBeNull();
    expect(within(card()).queryByRole('heading', { name: 'Video' })).toBeNull();
    expect(card()).not.toHaveTextContent('Video: ');
    await u.type(within(card()).getByRole('textbox', { name: 'Audio bitrate (kbit/s)' }), '96');
    await saveAndConfirm(u);
    await waitFor(() => expect(srv.puts).toHaveLength(1));
    expect(srv.puts[0]?.body.transcode).toEqual({ renditions: [hd], audio: { bitrate_kbps: 96 } });
    expect(screen.getAllByText(NOTE)).toHaveLength(1);
  });
});
