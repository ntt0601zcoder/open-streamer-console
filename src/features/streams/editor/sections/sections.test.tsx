import { screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Stream } from '../../../../api/queries';
import { signOut } from '../../../../api/session';
import { findReview, openEditor, saveAndConfirm, typeJson } from '../../../../test/editor';
import { json } from '../../../../test/http';
import { RAW, RESOLVED } from '../../../../test/streamServer';

vi.mock('../../../../ui/CodeEditor', () => import('../../../../test/editorMocks').then((m) => m.codeEditor));
vi.mock('../../../../ui/DiffView', () => import('../../../../test/editorMocks').then((m) => m.diffView));

afterEach(() => {
  signOut('user');
  history.replaceState(null, '', location.pathname);
});

const url = (i: number) => screen.getByRole('textbox', { name: `Input ${i} URL` }) as HTMLInputElement;
const region = (name: string) => screen.getByRole('region', { name });
const err422 = (errors: string[]) =>
  json(422, { error: { code: 'invalid_config', message: 'the config is invalid', errors } });
const THREE: Stream = {
  name: 'cam1',
  inputs: [{ url: 'srt://a:1' }, { url: 'srt://b:1', timeout_sec: 7 }, { url: 'srt://c:1' }],
};

describe('the editor sections', { timeout: 20_000 }, () => {
  describe('Inputs', () => {
    it('its controls show the values with the unit mark; an edit sets the draft; a 422 at its path shows on that control', async () => {
      const { srv, u } = await openEditor();
      expect(url(1)).toHaveValue('rtsp://cam.example/1');
      expect(region('Inputs')).toHaveTextContent('own');
      await u.clear(url(1));
      await u.type(url(1), 'srt://x:9');
      srv.putAnswers.push(err422(['stream "cam1": inputs[0].url: scheme not allowed']));
      await saveAndConfirm(u);
      await waitFor(() => expect(url(1)).toHaveAttribute('aria-invalid', 'true'));
      expect(srv.puts[0]?.body.inputs).toEqual([{ url: 'srt://x:9' }]);
    });

    it("Move up/down reorders, with the row's options; Remove; Add input is never disabled", async () => {
      const { srv, u } = await openEditor({ raw: THREE, resolved: THREE });
      await u.click(screen.getByRole('button', { name: 'Move input 2 up' }));
      expect(url(1)).toHaveValue('srt://b:1');
      expect(screen.getAllByRole('textbox', { name: 'Start limit (s)' })[0]).toHaveValue('7');
      await u.click(screen.getByRole('button', { name: 'Move input 1 down' }));
      expect(url(2)).toHaveValue('srt://b:1');
      await u.click(screen.getByRole('button', { name: 'Remove input 3' }));
      expect(screen.queryByRole('textbox', { name: 'Input 3 URL' })).toBeNull();
      for (let i = 0; i < 8; i++) await u.click(screen.getByRole('button', { name: 'Add input' }));
      expect(screen.getByRole('button', { name: 'Add input' })).toBeEnabled();
      expect(screen.getByRole('textbox', { name: 'Input 10 URL' })).toBeInTheDocument();
      await u.click(screen.getByRole('button', { name: 'Save' }));
      const h = await screen.findByRole('heading', { name: /problems to fix before saving/ });
      expect(h.parentElement).toHaveTextContent('Inputs: Inputs: At most 8 inputs.');
      expect(srv.puts).toHaveLength(0);
    });

    it('adding two inputs and leaving both empty keeps both rows; Save gives each "Give this input a URL, or remove it."', async () => {
      const { u } = await openEditor();
      await u.click(screen.getByRole('button', { name: 'Add input' }));
      await u.click(screen.getByRole('button', { name: 'Add input' }));
      expect(url(2)).toHaveValue('');
      expect(url(3)).toHaveValue('');
      await u.click(screen.getByRole('button', { name: 'Save' }));
      await screen.findByRole('heading', { name: '2 problems to fix before saving' });
      for (const i of [2, 3])
        expect(url(i)).toHaveAccessibleDescription(expect.stringContaining('Give this input a URL, or remove it.'));
    });

    it('after Move input 2 up, focus is on Move input 1 down; after Remove input 1, focus is on Input 1 URL', async () => {
      const { u } = await openEditor({ raw: THREE, resolved: THREE });
      await u.click(screen.getByRole('button', { name: 'Move input 2 up' }));
      await waitFor(() => expect(screen.getByRole('button', { name: 'Move input 1 down' })).toHaveFocus());
      await u.click(screen.getByRole('button', { name: 'Remove input 1' }));
      await waitFor(() => expect(url(1)).toHaveFocus());
    });

    it('an error on input 2 moves with it to input 1 after Move input 2 up', async () => {
      const { u } = await openEditor({ raw: THREE, resolved: THREE });
      await u.clear(url(2));
      await u.click(screen.getByRole('button', { name: 'Save' }));
      await screen.findByRole('heading', { name: '1 problem to fix before saving' });
      await u.click(screen.getByRole('button', { name: 'Move input 2 up' }));
      expect(url(1)).toHaveAttribute('aria-invalid', 'true');
      expect(url(2)).not.toHaveAttribute('aria-invalid');
    });

    it("Remove input 3 drops its errors from the summary and the nav's count", async () => {
      const four: Stream = { name: 'cam1', inputs: [...(THREE.inputs ?? []), { url: 'srt://d:1' }] };
      const { u } = await openEditor({ raw: four, resolved: four });
      await u.clear(url(3));
      await u.clear(url(4));
      await u.click(screen.getByRole('button', { name: 'Save' }));
      await screen.findByRole('heading', { name: '2 problems to fix before saving' });
      const nav = screen.getByRole('navigation', { name: 'Sections' });
      expect(within(nav).getByRole('button', { name: /^Inputs/ })).toHaveTextContent('2 errors');
      await u.click(screen.getByRole('button', { name: 'Remove input 3' }));
      const h = screen.getByRole('heading', { name: '1 problem to fix before saving' });
      expect(h.parentElement).toHaveTextContent('Inputs: Input 3 URL: Give this input a URL, or remove it.');
      expect(within(nav).getByRole('button', { name: /^Inputs/ })).toHaveTextContent('1 error');
      // Every line still focuses a control.
      await u.click(within(h.parentElement as HTMLElement).getByRole('button', { name: /Input 3 URL/ }));
      expect(url(3)).toHaveFocus();
    });

    it('the advanced options show read-only, names only, until Task 8c', async () => {
      const raw: Stream = {
        name: 'cam1',
        inputs: [{ url: 'srt://a:1', program: 2, pids: [256], headers: { Authorization: 'xxxxx' } }],
      };
      await openEditor({ raw, resolved: raw });
      const line = screen.getByText(/^Advanced options:/);
      expect(line).toHaveTextContent(
        'Advanced options: program 2, PIDs 256, 1 header (Authorization). Edit these in Advanced (JSON) for now.',
      );
      expect(line).not.toHaveTextContent('xxxxx');
    });

    it("removing the last input with a template says the template's inputs come back", async () => {
      const { u } = await openEditor();
      expect(region('Inputs')).toHaveTextContent("Removing this input makes the stream use cams's inputs again.");
      await u.click(screen.getByRole('button', { name: 'Remove input 1' }));
      expect(region('Inputs')).toHaveTextContent('This comes from cams after the save.');
      expect(within(region('Inputs')).getByRole('button', { name: /Undo reset/ })).toBeInTheDocument();
    });
  });

  describe('Outputs', () => {
    it("shows the resolved values with the inherited mark; each switch has its hint; a missing listener shows its note with Open Config while the switch is on; RTMP's adds that an enabled stream is refused", async () => {
      const { u } = await openEditor();
      const out = region('Outputs');
      expect(out).toHaveTextContent('inherited from cams');
      expect(within(out).getByRole('checkbox', { name: 'HLS' })).toHaveAccessibleDescription(
        'HTTP Live Streaming: plays in every browser.',
      );
      // SRT is on and this server has no SRT listener.
      expect(out).toHaveTextContent('No SRT listener on this server (server.srt.listen).');
      expect(out).toHaveTextContent('An enabled stream with this output on is refused until the listener is set.');
      expect(within(out).getAllByRole('link', { name: 'Open Config' }).length).toBeGreaterThan(0);
      await u.click(within(out).getByRole('checkbox', { name: 'SRT' }));
      expect(out).not.toHaveTextContent('No SRT listener');
      await u.click(within(out).getByRole('checkbox', { name: 'RTSP' }));
      expect(out).toHaveTextContent('No RTSP or RTSPS listener');
    });

    it('a 422 at outputs.rtmp shows on that switch with aria-invalid', async () => {
      const { srv, u } = await openEditor();
      srv.putAnswers.push(err422(['stream "cam1": check: outputs.rtmp: no RTMP listener']));
      await u.click(screen.getByRole('checkbox', { name: 'RTMP' }));
      await u.click(screen.getByRole('button', { name: 'Save' }));
      await u.click(within(await findReview()).getByRole('button', { name: 'Confirm save' }));
      await waitFor(() =>
        expect(screen.getByRole('checkbox', { name: 'RTMP' })).toHaveAttribute('aria-invalid', 'true'),
      );
    });
  });

  describe('Tracks', () => {
    it('Video and audio with a template writes [video, audio]; without one leaves layout out', async () => {
      const raw: Stream = { ...RAW, layout: ['video'] };
      const { srv, u, unmount } = await openEditor({ raw, resolved: { ...RESOLVED, layout: ['video'] } });
      expect(screen.getByRole('radio', { name: 'Video only' })).toBeChecked();
      await u.click(screen.getByRole('radio', { name: 'Video and audio' }));
      await saveAndConfirm(u);
      await waitFor(() => expect(srv.puts).toHaveLength(1));
      expect(srv.puts[0]?.body.layout).toEqual(['video', 'audio']);
      unmount();
      signOut('user');
      const own: Stream = { name: 'cam1', inputs: [{ url: 'srt://a:1' }], layout: ['audio'] };
      const two = await openEditor({ raw: own, resolved: own });
      await two.u.click(screen.getByRole('radio', { name: 'Video and audio' }));
      await saveAndConfirm(two.u);
      await waitFor(() => expect(two.srv.puts).toHaveLength(1));
      expect(two.srv.puts[0]?.body).toEqual({ name: 'cam1', inputs: [{ url: 'srt://a:1' }] });
    });

    it('a 422 at layout shows on the Tracks radiogroup', async () => {
      const { srv, u } = await openEditor();
      srv.putAnswers.push(err422(['stream "cam1": layout: needs video']));
      await u.click(screen.getByRole('radio', { name: 'Audio only' }));
      await saveAndConfirm(u);
      await waitFor(() =>
        expect(screen.getByRole('radiogroup', { name: 'Tracks' })).toHaveAccessibleDescription(
          expect.stringContaining('layout: needs video'),
        ),
      );
    });

    it('a language tag and a video-only layout are refused at Save: "The layout has no audio."', async () => {
      const { u } = await openEditor();
      await u.click(screen.getByRole('radio', { name: 'Video only' }));
      await u.type(screen.getByRole('textbox', { name: 'Language tag' }), 'en');
      await u.click(screen.getByRole('button', { name: 'Save' }));
      expect(screen.getByRole('textbox', { name: 'Language tag' })).toHaveAccessibleDescription(
        expect.stringContaining('The layout has no audio.'),
      );
    });
  });

  describe('Pending', () => {
    it('Play protection, Push, Transcoder, Watermark, DVR and Thumbnail show their read-only card with the JSON note, and a transcode error', async () => {
      const { srv, u } = await openEditor();
      for (const name of [
        'Play protection',
        'Push destinations',
        'Transcoder',
        'Watermark',
        'Recording (DVR)',
        'Thumbnail',
      ])
        expect(region(name)).toHaveTextContent('Edit these in Advanced (JSON) for now.');
      expect(region('Play protection')).toHaveTextContent('Part of outputs');
      srv.putAnswers.push(err422(['stream "cam1": check: transcode: no encoder nvenc on this host']));
      await u.type(screen.getByRole('textbox', { name: 'Language tag' }), 'en');
      await saveAndConfirm(u);
      await waitFor(() => expect(region('Transcoder')).toHaveTextContent('no encoder nvenc on this host'));
    });

    it('a change made in Advanced (JSON) shows on its Pending card before the save', async () => {
      const { u } = await openEditor();
      await u.click(screen.getByRole('button', { name: 'Edit as JSON' }));
      typeJson({ ...RAW, dvr: { retention_hours: 5 } });
      await u.click(screen.getByRole('button', { name: 'Back to the form' }));
      expect(region('Recording (DVR)')).toHaveTextContent('5');
      expect(region('Recording (DVR)')).toHaveTextContent('stops inheriting from cams when saved');
    });
  });
});
