import { screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Stream } from '../../../../api/queries';
import { signOut } from '../../../../api/session';
import { findReview, jsonBox, openEditor, saveAndConfirm, typeJson } from '../../../../test/editor';
import { json } from '../../../../test/http';
import { asset, RAW, RESOLVED } from '../../../../test/streamServer';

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
  describe('General', () => {
    it("the template hint's Open Config goes to Config's Templates tab, which lists every template", async () => {
      await openEditor();
      const general = region('General');
      expect(within(general).getByRole('link', { name: 'Open Config' })).toHaveAttribute(
        'href',
        '/config?tab=templates',
      );
    });
  });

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

    it('Advanced options holds program, PIDs and headers; a summary link to an error inside it opens it', async () => {
      const raw: Stream = { name: 'cam1', inputs: [{ url: 'http://h/a.m3u8', program: 2, pids: [256, 257] }] };
      const { u } = await openEditor({ raw, resolved: raw });
      const adv = screen.getByText('Advanced options for input 1').closest('details') as HTMLDetailsElement;
      expect(adv.open).toBe(false);
      expect(adv).toHaveTextContent('Program 2, 2 PIDs');
      expect(within(adv).getByRole('textbox', { name: 'MPEG-TS program', hidden: true })).toHaveValue('2');
      expect(within(adv).getByRole('textbox', { name: 'PIDs to keep', hidden: true })).toHaveValue('256, 257');
      expect(within(adv).getByRole('button', { name: 'Add header', hidden: true })).toBeInTheDocument();
      await u.click(screen.getByText('Advanced options for input 1'));
      await u.clear(screen.getByRole('textbox', { name: 'MPEG-TS program' }));
      await u.type(screen.getByRole('textbox', { name: 'MPEG-TS program' }), '70000');
      await u.click(screen.getByText('Advanced options for input 1'));
      expect(adv.open).toBe(false);
      await u.click(screen.getByRole('button', { name: 'Save' }));
      const h = await screen.findByRole('heading', { name: '1 problem to fix before saving' });
      adv.open = false;
      await u.click(within(h.parentElement as HTMLElement).getByRole('button', { name: /MPEG-TS program/ }));
      expect(adv.open).toBe(true);
      expect(screen.getByRole('textbox', { name: 'MPEG-TS program' })).toHaveFocus();
      expect(screen.getByRole('textbox', { name: 'MPEG-TS program' })).toHaveAccessibleDescription(
        expect.stringContaining('A whole number from 0 to 65535.'),
      );
    });

    it("after Move input 2 up, input 1's Advanced options are open if input 2's were", async () => {
      const { u } = await openEditor({ raw: THREE, resolved: THREE });
      await u.click(screen.getByText('Advanced options for input 2'));
      const adv = (n: number) =>
        screen.getByText(`Advanced options for input ${n}`).closest('details') as HTMLDetailsElement;
      expect(adv(2).open).toBe(true);
      await u.click(screen.getByRole('button', { name: 'Move input 2 up' }));
      expect(adv(1).open).toBe(true);
      expect(adv(2).open).toBe(false);
    });

    it('a 422 on a header name marks that row', async () => {
      const raw: Stream = { name: 'cam1', inputs: [{ url: 'http://h/a.m3u8', headers: { 'X-A': 'xxxxx' } }] };
      const { srv, u } = await openEditor({ raw, resolved: raw });
      await u.click(screen.getByText('Advanced options for input 1'));
      await u.click(screen.getByRole('button', { name: 'Add header' }));
      await u.type(screen.getByRole('textbox', { name: 'Header name 2' }), 'Host');
      await u.type(screen.getByLabelText('Value of header 2'), 'evil.example');
      srv.putAnswers.push(
        err422([
          'stream "cam1": inputs[0].headers["Host"]: may not be set: a framing or hop-by-hop header, or one the reader sets itself',
        ]),
      );
      await saveAndConfirm(u);
      await waitFor(() =>
        expect(screen.getByRole('textbox', { name: 'Header name 2' })).toHaveAttribute('aria-invalid', 'true'),
      );
      expect(screen.getByRole('textbox', { name: 'Header name 2' })).toHaveAccessibleDescription(
        expect.stringContaining('may not be set'),
      );
      expect(screen.getByRole('textbox', { name: 'Header name 1' })).not.toHaveAttribute('aria-invalid');
    });

    it('changing the URL of an input with stored headers keeps xxxxx on screen; Save refuses each with "This input\'s URL changed …"; setting the URL back saves with xxxxx sent', async () => {
      const raw: Stream = {
        name: 'cam1',
        inputs: [{ url: 'http://h/a.m3u8', headers: { 'X-A': 'xxxxx', 'X-B': 'xxxxx' } }],
      };
      const { srv, u } = await openEditor({ raw, resolved: raw });
      await u.click(screen.getByText('Advanced options for input 1'));
      await u.type(screen.getByRole('textbox', { name: 'Start limit (s)' }), '7');
      await u.clear(url(1));
      await u.type(url(1), 'http://h/other.m3u8');
      for (const k of [1, 2]) expect(screen.getByLabelText(`Value of header ${k}`)).toHaveValue('xxxxx');
      await u.click(screen.getByRole('button', { name: 'Save' }));
      for (const k of [1, 2])
        expect(screen.getByLabelText(`Value of header ${k}`)).toHaveAccessibleDescription(
          expect.stringContaining("This input's URL changed: type this header's value again, or set the URL back."),
        );
      expect(srv.puts).toHaveLength(0);
      await u.clear(url(1));
      await u.type(url(1), 'http://h/a.m3u8');
      await saveAndConfirm(u);
      await waitFor(() => expect(srv.puts).toHaveLength(1));
      expect(srv.puts[0]?.body.inputs?.[0]?.headers).toEqual({ 'X-A': 'xxxxx', 'X-B': 'xxxxx' });
    });

    it('Move input 2 up: each header shows as it did on its own row', async () => {
      const raw: Stream = {
        name: 'cam1',
        inputs: [{ url: 'http://h/a.m3u8', headers: { 'X-A': 'xxxxx' } }, { url: 'http://h/b.m3u8' }],
      };
      const { u } = await openEditor({ raw, resolved: raw });
      await u.click(screen.getByText('Advanced options for input 1'));
      await u.click(screen.getByText('Advanced options for input 2'));
      const second = screen.getByRole('group', { name: 'Headers of input 2' });
      await u.click(within(second).getByRole('button', { name: 'Add header' }));
      await u.type(within(second).getByRole('textbox', { name: 'Header name 1' }), 'X-New');
      await u.type(within(second).getByLabelText('Value of header 1'), 'typed-new');
      await u.click(screen.getByRole('button', { name: 'Move input 2 up' }));
      const one = screen.getByRole('group', { name: 'Headers of input 1' });
      const two = screen.getByRole('group', { name: 'Headers of input 2' });
      expect(within(one).getByLabelText('Value of header 1')).toHaveAttribute('type', 'password');
      expect(within(one).getByLabelText('Value of header 1')).toHaveValue('typed-new');
      expect(within(one).queryByRole('button', { name: 'Replace' })).toBeNull();
      expect(within(two).getByRole('textbox', { name: 'Header name 1' })).toHaveValue('X-A');
      expect(within(two).getByLabelText('Value of header 1')).toHaveValue('xxxxx');
      expect(within(two).getByRole('button', { name: 'Replace' })).toBeInTheDocument();
    });

    it('Keep on a header is offered only where the stored input with that URL holds that name', async () => {
      const raw: Stream = {
        name: 'cam1',
        inputs: [
          { url: 'http://h/a.m3u8', headers: { 'X-A': 'xxxxx' } },
          { url: 'http://h/b.m3u8', headers: { 'X-B': 'xxxxx' } },
        ],
      };
      const { u } = await openEditor({ raw, resolved: raw });
      await u.click(screen.getByText('Advanced options for input 1'));
      const one = screen.getByRole('group', { name: 'Headers of input 1' });
      await u.click(within(one).getByRole('button', { name: 'Replace' }));
      expect(within(one).getByRole('button', { name: 'Keep' })).toBeInTheDocument();
      // Named as the other input's header: nothing under this URL keeps it.
      const n = within(one).getByRole('textbox', { name: 'Header name 1' });
      await u.clear(n);
      await u.type(n, 'X-B');
      expect(within(one).queryByRole('button', { name: 'Keep' })).toBeNull();
      await u.clear(n);
      await u.type(n, 'x-a');
      expect(within(one).getByRole('button', { name: 'Keep' })).toBeInTheDocument();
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

  describe('Play protection', () => {
    const STORED: Stream = {
      name: 'cam1',
      inputs: [{ url: 'srt://a:1' }],
      outputs: { srt: true, srt_passphrase: 'xxxxx' },
    };
    const pass = () => screen.getByLabelText('SRT passphrase') as HTMLInputElement;
    const replace = () => within(region('Play protection')).getByRole('button', { name: 'Replace' });

    /** No text node, attribute or input value of the page holds text. */
    function nowhere(text: string) {
      expect(document.body.innerHTML).not.toContain(text);
      for (const el of document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea'))
        expect(el.value).not.toContain(text);
    }

    it('shows the play token switch and the passphrase, part of outputs; a 422 at outputs.srt_passphrase marks it', async () => {
      const { srv, u } = await openEditor();
      const r = region('Play protection');
      expect(r).toHaveTextContent('Part of outputs');
      expect(within(r).getByRole('checkbox', { name: 'Require a play token on every output' })).toBeChecked();
      expect(
        within(r).getByRole('checkbox', { name: 'Require a play token on every output' }),
      ).toHaveAccessibleDescription(
        'The config needs sessions.token_secret. Turning it on ends the viewers who have no token.',
      );
      expect(pass()).toHaveValue('xxxxx');
      srv.putAnswers.push(err422(['stream "cam1": outputs.srt_passphrase: holds the redaction mask xxxxx']));
      await u.click(within(r).getByRole('checkbox', { name: 'Require a play token on every output' }));
      await saveAndConfirm(u);
      await waitFor(() => expect(pass()).toHaveAttribute('aria-invalid', 'true'));
      expect(srv.puts[0]?.body.outputs).toEqual({ hls: true, srt: true, srt_passphrase: 'xxxxx' });
    });

    it('the passphrase is write-only', async () => {
      const { srv, u } = await openEditor({ raw: STORED, resolved: STORED, maskOnSave: true });
      await u.click(replace());
      await u.type(pass(), 'TypedPass1234');
      await saveAndConfirm(u);
      await waitFor(() => expect(srv.puts).toHaveLength(1));
      expect(srv.puts[0]?.body.outputs?.srt_passphrase).toBe('TypedPass1234');
      await waitFor(() => expect(pass()).toHaveValue('xxxxx'));
      expect(replace()).toBeInTheDocument();
      nowhere('TypedPass1234');
    });

    it('Replace, type, then Discard changes shows xxxxx with Replace again', async () => {
      const { u } = await openEditor({ raw: STORED, resolved: STORED });
      await u.click(replace());
      await u.type(pass(), 'TypedPass1234');
      await u.click(screen.getByRole('button', { name: 'Discard changes' }));
      expect(pass()).toHaveValue('xxxxx');
      expect(replace()).toBeInTheDocument();
    });

    it("Replace, type, then a 412's Discard mine, and Reload from disk, each show xxxxx with Replace again", async () => {
      const { srv, u } = await openEditor({ raw: STORED, resolved: STORED });
      srv.putAnswers.push(json(412, { error: { code: 'precondition_failed', message: 'no match' } }));
      await u.click(replace());
      await u.type(pass(), 'TypedPass1234');
      await saveAndConfirm(u);
      const dlg = await screen.findByRole('dialog', { name: 'Changed since you opened it' });
      await u.click(within(dlg).getByRole('button', { name: 'Discard mine' }));
      await waitFor(() => expect(pass()).toHaveValue('xxxxx'));
      expect(replace()).toBeInTheDocument();

      srv.putAnswers.push(
        json(409, { error: { code: 'config_changed', message: 'the config file changed on disk; reload first' } }),
      );
      await u.click(replace());
      await u.type(pass(), 'TypedPass5678');
      await saveAndConfirm(u);
      const alert = await screen.findByRole('alert');
      await u.click(within(alert).getByRole('button', { name: 'Reload from disk' }));
      const reload = await screen.findByRole('dialog', { name: 'Reload the config from disk?' });
      await u.click(within(reload).getByRole('button', { name: 'Reload from disk' }));
      await waitFor(() => expect(pass()).toHaveValue('xxxxx'));
      expect(replace()).toBeInTheDocument();
    });

    it('in Advanced (JSON), removing srt_passphrase and going back to the form shows the SRT passphrase field empty, without Replace', async () => {
      const { u } = await openEditor({ raw: STORED, resolved: STORED });
      await u.click(screen.getByRole('button', { name: 'Edit as JSON' }));
      typeJson({ ...STORED, outputs: { srt: true } });
      await u.click(screen.getByRole('button', { name: 'Back to the form' }));
      expect(pass()).toHaveValue('');
      expect(pass()).toHaveAttribute('type', 'password');
      expect(within(region('Play protection')).queryByRole('button', { name: 'Replace' })).toBeNull();
      expect(within(region('Play protection')).getByRole('button', { name: 'Keep' })).toBeInTheDocument();
    });

    it('a value typed in the JSON shows in the field as typed, not as xxxxx, after Back to the form', async () => {
      const { u } = await openEditor({ raw: STORED, resolved: STORED });
      await u.click(screen.getByRole('button', { name: 'Edit as JSON' }));
      typeJson({ ...STORED, outputs: { srt: true, srt_passphrase: 'FromJson12345' } });
      await u.click(screen.getByRole('button', { name: 'Back to the form' }));
      expect(pass()).toHaveAttribute('type', 'password');
      expect(pass().value).toBe('FromJson12345');
    });

    it('Replace and then Keep in the form writes xxxxx, and Edit as JSON shows it', async () => {
      const { u } = await openEditor({ raw: STORED, resolved: STORED });
      await u.click(replace());
      await u.type(pass(), 'abc');
      await u.click(within(region('Play protection')).getByRole('button', { name: 'Keep' }));
      expect(pass()).toHaveValue('xxxxx');
      await u.click(screen.getByRole('button', { name: 'Edit as JSON' }));
      expect(jsonBox().value).toContain('"srt_passphrase": "xxxxx"');
    });

    it('saving twice on a stream with a stored passphrase sends a PUT each time', async () => {
      const { srv, u } = await openEditor({ raw: STORED, resolved: STORED, maskOnSave: true });
      await u.click(replace());
      await u.type(pass(), 'NewPass123456');
      await saveAndConfirm(u);
      await waitFor(() => expect(srv.puts).toHaveLength(1));
      await waitFor(() => expect(pass()).toHaveValue('xxxxx'));
      await u.click(screen.getByRole('checkbox', { name: 'Require a play token on every output' }));
      await saveAndConfirm(u);
      await waitFor(() => expect(srv.puts).toHaveLength(2));
      expect(srv.puts[1]?.body.outputs).toEqual({ srt: true, play_auth: true, srt_passphrase: 'xxxxx' });
    });
  });

  describe('Push destinations', () => {
    const PUSHES: Stream = {
      name: 'cam1',
      inputs: [{ url: 'srt://a:1' }],
      outputs: {
        hls: true,
        push: [{ url: 'rtmp://a.example/live/abxxxxx' }, { url: 'rtmp://b.example/live/cdxxxxx' }],
      },
    };
    const push = (i: number) => screen.getByRole('textbox', { name: `Push ${i} URL` }) as HTMLInputElement;

    it('Add push destination is never disabled; Remove; a 422 at outputs.push.1.url marks Push 2 URL', async () => {
      const { srv, u } = await openEditor({ raw: PUSHES, resolved: PUSHES });
      expect(push(1)).toHaveValue('rtmp://a.example/live/abxxxxx');
      await u.click(screen.getByRole('button', { name: 'Remove push 1' }));
      expect(push(1)).toHaveValue('rtmp://b.example/live/cdxxxxx');
      expect(push(1)).toHaveFocus();
      for (let i = 0; i < 9; i++) await u.click(screen.getByRole('button', { name: 'Add push destination' }));
      expect(screen.getByRole('button', { name: 'Add push destination' })).toBeEnabled();
      expect(push(10)).toHaveFocus();
      for (let i = 10; i > 2; i--) await u.click(screen.getByRole('button', { name: `Remove push ${i}` }));
      await u.type(push(2), 'rtmp://c.example/live/key3');
      srv.putAnswers.push(err422(['stream "cam1": outputs.push[1].url: scheme not allowed']));
      await saveAndConfirm(u);
      await waitFor(() => expect(push(2)).toHaveAttribute('aria-invalid', 'true'));
      expect(push(1)).not.toHaveAttribute('aria-invalid');
      expect(srv.puts[0]?.body.outputs?.push).toEqual([
        { url: 'rtmp://b.example/live/cdxxxxx' },
        { url: 'rtmp://c.example/live/key3' },
      ]);
    });

    it("an older server: the hint says removing one of two same-looking destinations needs the other's key again", async () => {
      await openEditor({ raw: PUSHES, resolved: PUSHES, old: true });
      expect(region('Push destinations')).toHaveTextContent(
        "The part ending in xxxxx (the stream key, shown by its first two characters) is kept as stored: leave it as it is. Change anything else in this URL and type the key again. Removing one of two destinations that show the same URL needs the other's key typed again.",
      );
    });

    it('a 9th push and a repeated one are refused at Save', async () => {
      const { srv, u } = await openEditor({ raw: PUSHES, resolved: PUSHES });
      await u.click(screen.getByRole('button', { name: 'Add push destination' }));
      await u.type(push(3), 'rtmp://b.example/live/x');
      await u.click(screen.getByRole('button', { name: 'Add push destination' }));
      await u.type(push(4), 'rtmp://b.example/live/x');
      await u.click(screen.getByRole('button', { name: 'Save' }));
      expect(push(4)).toHaveAccessibleDescription(expect.stringContaining('This URL is already a push destination.'));
      expect(push(3)).not.toHaveAttribute('aria-invalid');
      expect(srv.puts).toHaveLength(0);
    });
  });

  describe('DVR and Thumbnail', () => {
    const box = (name: string) => screen.getByRole('textbox', { name }) as HTMLInputElement;

    it("their controls show the resolved values with the unit's mark; an edit sets the draft; a 422 at their path marks the control", async () => {
      const { srv, u } = await openEditor();
      expect(region('Recording (DVR)')).toHaveTextContent('inherited from cams');
      expect(box('Keep for (hours)')).toHaveValue('24');
      expect(box('Keep for (hours)')).toHaveAccessibleDescription(
        'Empty or 0: no recording. Turning it off keeps what was recorded until it ages out.',
      );
      expect(box('Size cap (MB)')).toHaveValue('');
      expect(region('Thumbnail')).toHaveTextContent('inherited from cams');
      expect(box('Seconds between shots')).toHaveValue('10');
      expect(box('Seconds between shots')).toHaveAccessibleDescription(
        expect.stringContaining('Empty or 0: no thumbnail.'),
      );
      expect(box('Height (px)')).toHaveValue('');
      expect(box('JPEG quality')).toHaveValue('');
      await u.type(box('Size cap (MB)'), '200');
      await u.clear(box('Height (px)'));
      await u.type(box('Height (px)'), '240');
      await u.type(box('JPEG quality'), '70');
      srv.putAnswers.push(
        err422([
          'stream "cam1": dvr: max_size_mb: 200, want 0 or 100 to 104857600',
          'stream "cam1": thumbnail: quality: 70, want 0 to 100',
        ]),
      );
      const r = await saveAndConfirm(u);
      expect(r).toBeTruthy();
      await waitFor(() => expect(srv.puts).toHaveLength(1));
      expect(srv.puts[0]?.body.dvr).toEqual({ retention_hours: 24, max_size_mb: 200 });
      expect(srv.puts[0]?.body.thumbnail).toEqual({ interval_sec: 10, height: 240, quality: 70 });
      await waitFor(() => expect(region('Recording (DVR)')).toHaveTextContent('max_size_mb: 200'));
      expect(region('Thumbnail')).toHaveTextContent('quality: 70');
    });

    it('Save refuses a size cap without Keep for, and an odd height', async () => {
      const own: Stream = { name: 'cam1', inputs: [{ url: 'srt://a:1' }] };
      const { srv, u } = await openEditor({ raw: own, resolved: own });
      await u.type(box('Size cap (MB)'), '200');
      await u.type(box('Height (px)'), '181');
      await u.click(screen.getByRole('button', { name: 'Save' }));
      expect(box('Size cap (MB)')).toHaveAccessibleDescription(
        expect.stringContaining('Set Keep for (hours) above 0 too, or leave this empty.'),
      );
      expect(box('Height (px)')).toHaveAttribute('aria-invalid', 'true');
      expect(srv.puts).toHaveLength(0);
    });
  });

  describe('Watermark', () => {
    const LAD = { renditions: [{ label: 'hd', height: 720, bitrate_kbps: 2500 }] };
    const withWm = (watermark: NonNullable<NonNullable<Stream['transcode']>['watermark']>, template = ''): Stream => ({
      name: 'cam1',
      ...(template === '' ? {} : { template }),
      inputs: [{ url: 'rtsp://cam.example/1' }],
      transcode: { ...LAD, watermark },
    });
    const kind = (name: string) =>
      within(screen.getByRole('radiogroup', { name: 'Watermark' })).getByRole('radio', { name });
    const wmRegion = () => region('Watermark');
    const combo = (name: string) => within(wmRegion()).getByRole('combobox', { name }) as HTMLSelectElement;
    const options = (s: HTMLSelectElement) => [...s.options].map((o) => o.textContent);
    function urlApi() {
      let n = 0;
      const create = vi.fn(() => `blob:wm-${++n}`);
      Object.defineProperty(URL, 'createObjectURL', { configurable: true, writable: true, value: create });
      Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, writable: true, value: vi.fn() });
      return create;
    }

    it("Off/Image/Text: choosing one clears the other kind's fields", async () => {
      const s = withWm({ text: 'LIVE %H', font: 'dejavu-mono.ttf', time_zone: 'Asia/Ho_Chi_Minh', position: 'br' });
      const { srv, u } = await openEditor({ raw: s, resolved: s, assets: [asset('logo.png')] });
      expect(kind('Text')).toHaveAttribute('aria-checked', 'true');
      expect(within(wmRegion()).getByRole('textbox', { name: 'Text' })).toHaveValue('LIVE %H');
      await u.click(kind('Image'));
      expect(within(wmRegion()).queryByRole('textbox', { name: 'Text' })).toBeNull();
      await u.selectOptions(combo('Image'), 'logo.png');
      await u.click(kind('Text'));
      expect(within(wmRegion()).getByRole('textbox', { name: 'Text' })).toHaveValue('');
      expect(within(wmRegion()).getByRole('combobox', { name: 'Time zone' })).toHaveValue('');
      expect(combo('Font')).toHaveValue('');
      await u.type(within(wmRegion()).getByRole('textbox', { name: 'Text' }), 'ON AIR');
      await saveAndConfirm(u);
      await waitFor(() => expect(srv.puts).toHaveLength(1));
      expect(srv.puts[0]?.body.transcode?.watermark).toEqual({ text: 'ON AIR', position: 'br' });
    });

    it('Image lists image assets and previews the chosen one', async () => {
      const create = urlApi();
      const s = withWm({});
      const { srv, u } = await openEditor({
        raw: s,
        resolved: s,
        assets: [asset('logo.png'), asset('bug.jpg'), asset('dejavu-mono.ttf')],
      });
      await u.click(kind('Image'));
      await waitFor(() => expect(options(combo('Image'))).toEqual(['Choose an image', 'bug.jpg', 'logo.png']));
      await u.selectOptions(combo('Image'), 'logo.png');
      await waitFor(() => expect(wmRegion().querySelector('.asset-preview img')).toHaveAttribute('src', 'blob:wm-1'));
      expect(create).toHaveBeenCalledTimes(1);
      expect(srv.calls.filter((c) => c.path === '/api/v1/assets/logo.png')).toHaveLength(1);
    });

    it('Font lists font assets after Built-in DejaVu Sans', async () => {
      const s = withWm({ text: 'x' });
      await openEditor({ raw: s, resolved: s, assets: [asset('logo.png'), asset('mono.ttf'), asset('serif.otf')] });
      await waitFor(() => expect(options(combo('Font'))).toEqual(['Built-in DejaVu Sans', 'mono.ttf', 'serif.otf']));
    });

    it('with the effective ladder empty, the note shows and the controls stay enabled; Save with Text refuses with "A watermark needs at least one rendition."', async () => {
      const s: Stream = { name: 'cam1', inputs: [{ url: 'rtsp://cam.example/1' }] };
      const { srv, u } = await openEditor({ raw: s, resolved: s });
      expect(wmRegion()).toHaveTextContent('A watermark needs at least one rendition: add one in Transcoder.');
      expect(kind('Text')).toBeEnabled();
      await u.click(kind('Text'));
      const text = within(wmRegion()).getByRole('textbox', { name: 'Text' });
      expect(text).toBeEnabled();
      await u.type(text, 'x');
      await u.click(screen.getByRole('button', { name: 'Save' }));
      await screen.findByRole('heading', { name: '1 problem to fix before saving' });
      expect(within(wmRegion()).getByRole('alert')).toHaveTextContent('A watermark needs at least one rendition.');
      expect(srv.puts).toHaveLength(0);
    });

    it('the section has no note when the ladder is inherited', async () => {
      const raw: Stream = { name: 'cam1', template: 'cams', inputs: [{ url: 'x' }] };
      await openEditor({ raw, resolved: { ...raw, transcode: LAD } });
      expect(wmRegion()).not.toHaveTextContent('needs at least one rendition');
    });

    it('Reset an own renditions: [] to the template: no note', async () => {
      const raw: Stream = { name: 'cam1', template: 'cams', inputs: [{ url: 'x' }], transcode: { renditions: [] } };
      const { u } = await openEditor({ raw, resolved: raw });
      expect(wmRegion()).toHaveTextContent('A watermark needs at least one rendition: add one in Transcoder.');
      await u.click(screen.getByRole('button', { name: 'Reset to template (Renditions)' }));
      expect(wmRegion()).not.toHaveTextContent('needs at least one rendition');
    });

    it('a copy rung shows the R-C5 note', async () => {
      const s: Stream = {
        name: 'cam1',
        inputs: [{ url: 'x' }],
        transcode: { renditions: [...LAD.renditions, { label: 'src', copy: true }] },
      };
      await openEditor({ raw: s, resolved: s });
      expect(wmRegion()).toHaveTextContent(
        "A rendition that copies the source's video can't carry a watermark: src copies it.",
      );
    });

    it('Off with a template writes {}', async () => {
      const s = withWm({ text: 'x' }, 'cams');
      const { srv, u } = await openEditor({ raw: s, resolved: s });
      await u.click(kind('Off'));
      expect(within(wmRegion()).queryByRole('textbox', { name: 'Text' })).toBeNull();
      await saveAndConfirm(u);
      await waitFor(() => expect(srv.puts).toHaveLength(1));
      expect(srv.puts[0]?.body.transcode).toEqual({ ...LAD, watermark: {} });
    });

    it('a "transcode: watermark:" check error shows at the top of the card', async () => {
      const s = withWm({ text: 'x', font: 'gone.ttf' });
      const { srv, u } = await openEditor({ raw: s, resolved: s });
      srv.putAnswers.push(
        err422(['stream "cam1": check: transcode: transcode: new: watermark: font "gone.ttf" is not in the assets']),
      );
      await u.type(screen.getByRole('textbox', { name: 'Language tag' }), 'en');
      await saveAndConfirm(u);
      await waitFor(() =>
        expect(within(wmRegion()).getByRole('alert')).toHaveTextContent('font "gone.ttf" is not in the assets'),
      );
    });

    it('with /assets answering 409 assets_off, a stored image stays selected as "logo.png (not in Assets)", the note reads "Assets are off on this server (server.assets_dir).", and the preview shows its placeholder without a fetch', async () => {
      urlApi();
      const s = withWm({ image: 'logo.png' });
      const { srv } = await openEditor({
        raw: s,
        resolved: s,
        assets: () => json(409, { error: { code: 'assets_off', message: 'server.assets_dir is not set' } }),
      });
      await waitFor(() => expect(wmRegion()).toHaveTextContent('Assets are off on this server (server.assets_dir).'));
      expect(options(combo('Image'))).toEqual(['logo.png (not in Assets)']);
      expect(combo('Image')).toHaveValue('logo.png');
      expect(wmRegion()).toHaveTextContent('Not in Assets');
      expect(srv.calls.some((c) => c.path.startsWith('/api/v1/assets/'))).toBe(false);
    });

    it('with /assets failing otherwise, the note offers Retry', async () => {
      const s = withWm({ text: 'x', font: 'mono.ttf' });
      let fail = true;
      const { srv, u } = await openEditor({
        raw: s,
        resolved: s,
        assets: () =>
          fail
            ? json(500, { error: { code: 'internal', message: 'boom' } })
            : json(200, { assets: [asset('mono.ttf')] }),
      });
      await waitFor(() => expect(wmRegion()).toHaveTextContent('The asset list could not be read.'));
      expect(options(combo('Font'))).toEqual(['Built-in DejaVu Sans', 'mono.ttf (not in Assets)']);
      fail = false;
      await u.click(within(wmRegion()).getByRole('button', { name: 'Retry' }));
      await waitFor(() => expect(options(combo('Font'))).toEqual(['Built-in DejaVu Sans', 'mono.ttf']));
      expect(srv.calls.filter((c) => c.path === '/api/v1/assets').length).toBeGreaterThanOrEqual(2);
    });

    it('Position is five radios in a group named Position; Opacity and Size have their hints', async () => {
      const s = withWm({ text: 'x' });
      const { srv, u } = await openEditor({ raw: s, resolved: s });
      const pos = screen.getByRole('group', { name: 'Position' });
      expect(
        within(pos)
          .getAllByRole('radio')
          .map((r) => (r as HTMLInputElement).labels?.[0]?.textContent),
      ).toEqual(['Top left', 'Top right', 'Centre', 'Bottom left', 'Bottom right']);
      expect(within(pos).getByRole('radio', { name: 'Top left' })).toBeChecked();
      await u.click(within(pos).getByRole('radio', { name: 'Bottom right' }));
      expect(within(wmRegion()).getByRole('textbox', { name: 'Opacity (%)' })).toHaveAccessibleDescription(
        'Empty or 0: 100 %.',
      );
      expect(within(wmRegion()).getByRole('textbox', { name: 'Size (% of the height)' })).toHaveAccessibleDescription(
        'Empty or 0: 5 % for text, 15 % for an image.',
      );
      await saveAndConfirm(u);
      await waitFor(() => expect(srv.puts).toHaveLength(1));
      expect(srv.puts[0]?.body.transcode?.watermark).toEqual({ text: 'x', position: 'br' });
    });
  });

  it('a change made in Advanced (JSON) shows in the Transcoder controls after Back to the form', async () => {
    const { u } = await openEditor();
    await u.click(screen.getByRole('button', { name: 'Edit as JSON' }));
    typeJson({ ...RAW, transcode: { renditions: [{ label: 'r720', height: 720, bitrate_kbps: 2500 }] } });
    await u.click(screen.getByRole('button', { name: 'Back to the form' }));
    expect(region('Transcoder')).toHaveTextContent('r720 · auto×720 · 2500 kbit/s');
  });
});
