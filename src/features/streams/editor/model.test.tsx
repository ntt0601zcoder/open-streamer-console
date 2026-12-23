import { act, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Stream } from '../../../api/queries';
import { signOut } from '../../../api/session';
import { settleRescues } from '../../../app/leaveGuard';
import { StreamEdit } from '../../../pages/StreamEdit';
import { findReview, jsonBox, openEditor, reviewRegion, saveAndConfirm, status, typeJson } from '../../../test/editor';
import { json } from '../../../test/http';
import { renderUi, signInAs } from '../../../test/render';
import { fakeServer, RAW, RESOLVED } from '../../../test/streamServer';
import { TEMPLATE_FIRST } from '../inherit';
import { BEHIND_NOTE } from './ReviewStep';

vi.mock('../../../ui/CodeEditor', () => import('../../../test/editorMocks').then((m) => m.codeEditor));
vi.mock('../../../ui/DiffView', () => import('../../../test/editorMocks').then((m) => m.diffView));

afterEach(() => {
  signOut('user');
  history.replaceState(null, '', location.pathname);
});

const err = (code: number, c: string, message: string, errors: string[] = []) =>
  json(code, { error: { code: c, message, errors } });
const sw = (name: string) => screen.getByRole('checkbox', { name });
const lang = () => screen.getByRole('textbox', { name: 'Language tag' }) as HTMLInputElement;
const save = () => screen.getByRole('button', { name: 'Save' });
const OWN: Stream = { name: 'cam1', inputs: [{ url: 'rtsp://cam.example/1' }], outputs: { hls: true } };

describe('the editor model', { timeout: 20_000 }, () => {
  it('the first edit of an inherited unit seeds it from /resolved, masks included', async () => {
    const { srv, u } = await openEditor();
    expect(sw('HLS')).toBeChecked();
    await u.click(sw('DASH'));
    await u.click(save());
    const r = await findReview();
    expect(r).toHaveTextContent('This stream will stop inheriting outputs from template cams.');
    await u.click(within(r).getByRole('button', { name: 'Confirm save' }));
    await waitFor(() => expect(srv.puts).toHaveLength(1));
    expect(srv.puts[0]?.body.outputs).toEqual({
      hls: true,
      dash: true,
      srt: true,
      play_auth: true,
      srt_passphrase: 'xxxxx',
    });
  });

  it('an untouched inherited unit stays absent in the PUT body', async () => {
    const { srv, u } = await openEditor();
    await u.click(sw(/^Disabled/ as unknown as string));
    await saveAndConfirm(u);
    await waitFor(() => expect(srv.puts).toHaveLength(1));
    expect(srv.puts[0]?.body).toEqual({ ...RAW, disabled: true });
  });

  it('Reset to template makes the unit not written', async () => {
    const { srv, u } = await openEditor();
    await u.click(sw('DASH'));
    const outputs = screen.getByRole('region', { name: 'Outputs' });
    await u.click(within(outputs).getByRole('button', { name: 'Reset to template' }));
    expect(status()).toHaveTextContent('No unsaved changes');
    await u.click(save());
    expect(await screen.findByText('Nothing to save.')).toBeInTheDocument();
    expect(srv.puts).toHaveLength(0);
  });

  it('Reset an own unit: its controls give way to "This comes from {t} after the save" and Undo reset; Undo reset puts the base\'s value back', async () => {
    const { u } = await openEditor({
      raw: { ...RAW, audio_language: 'vi' },
      resolved: { ...RESOLVED, audio_language: 'vi' },
    });
    const tracks = screen.getByRole('region', { name: 'Tracks and language' });
    await u.click(within(tracks).getByRole('button', { name: /Reset to template.*Language tag/ }));
    expect(within(tracks).getByText('This comes from cams after the save. Its values show then.')).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Language tag' })).toBeNull();
    await u.click(within(tracks).getByRole('button', { name: /Undo reset/ }));
    expect(lang()).toHaveValue('vi');
    expect(status()).toHaveTextContent('No unsaved changes');
  });

  it('a template change makes each unit the draft does not write show "This comes from {t} after the save." with no Undo reset; setting the template back shows the controls again', async () => {
    const { u } = await openEditor();
    const tpl = screen.getByRole('combobox', { name: 'Template' });
    await u.clear(tpl);
    await u.type(tpl, 'prot');
    const outputs = screen.getByRole('region', { name: 'Outputs' });
    expect(within(outputs).getByText('This comes from prot after the save.')).toBeInTheDocument();
    expect(within(outputs).queryByRole('button', { name: /Undo reset/ })).toBeNull();
    // Inputs are written here: their controls stay.
    expect(screen.getByRole('textbox', { name: 'Input 1 URL' })).toBeInTheDocument();
    await u.clear(tpl);
    await u.type(tpl, 'cams');
    expect(sw('HLS')).toBeChecked();
  });

  it("removing every inherited input says the stream keeps the template's inputs, not that it has none", async () => {
    const { srv, u } = await openEditor({
      raw: { name: 'cam1', template: 'cams' },
      resolved: { ...RESOLVED, inputs: [{ url: 'rtsp://cam.example/1' }] },
    });
    const inputs = screen.getByRole('region', { name: 'Inputs' });
    expect(within(inputs).getByText('inherited from cams')).toBeInTheDocument();
    // Another edit keeps the draft apart from the stored record, so the emptied list stays in it.
    await u.type(lang(), 'en');
    await u.click(within(inputs).getByRole('button', { name: 'Remove input 1' }));
    expect(within(inputs).getByText('inherited from cams')).toBeInTheDocument();
    expect(within(inputs).queryByText(/^No inputs yet/)).toBeNull();
    expect(
      within(inputs).getByText("No inputs of its own: it uses cams's inputs. Add one to write them here."),
    ).toBeInTheDocument();
    // No inputs are written: the save sends the language tag alone.
    await saveAndConfirm(u);
    await waitFor(() => expect(srv.puts).toHaveLength(1));
    expect(srv.puts[0]?.body).toEqual({ name: 'cam1', template: 'cams', audio_language: 'en' });
  });

  it('typing never runs a check: a half-typed number and an empty URL show no error until Save', async () => {
    const { srv, u } = await openEditor();
    await u.type(screen.getByRole('textbox', { name: 'Start limit (s)' }), '1a');
    await u.clear(screen.getByRole('textbox', { name: 'Input 1 URL' }));
    expect(screen.queryByText('A whole number from 0 to 300.')).toBeNull();
    expect(screen.getByRole('textbox', { name: 'Input 1 URL' })).not.toHaveAttribute('aria-invalid');
    await u.click(save());
    const summary = await screen.findByRole('heading', { name: '2 problems to fix before saving' });
    expect(summary.closest('.editor-summary')).toHaveFocus();
    expect(screen.getByRole('textbox', { name: 'Input 1 URL' })).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('textbox', { name: 'Start limit (s)' })).toHaveAccessibleDescription(
      expect.stringContaining('A whole number from 0 to 300.'),
    );
    expect(srv.puts).toHaveLength(0);
  });

  it('editing a control clears its own error and no other', async () => {
    const { u } = await openEditor();
    await u.type(screen.getByRole('textbox', { name: 'Start limit (s)' }), 'x');
    await u.clear(screen.getByRole('textbox', { name: 'Input 1 URL' }));
    await u.click(save());
    await screen.findByRole('heading', { name: '2 problems to fix before saving' });
    await u.type(screen.getByRole('textbox', { name: 'Input 1 URL' }), 's');
    expect(screen.getByRole('textbox', { name: 'Input 1 URL' })).not.toHaveAttribute('aria-invalid');
    expect(screen.getByRole('textbox', { name: 'Start limit (s)' })).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('heading', { name: '1 problem to fix before saving' })).toBeInTheDocument();
  });

  it('the first Save sends no request and opens the review; Confirm save sends exactly one PUT, with If-Match', async () => {
    const { srv, u } = await openEditor();
    await u.type(lang(), 'en');
    const before = srv.calls.length;
    await u.click(save());
    const r = await findReview();
    expect(srv.calls.slice(before).filter((c) => c.method !== 'GET')).toHaveLength(0);
    expect(within(r).getByRole('heading', { name: 'Review the save' })).toHaveFocus();
    expect(r).toHaveTextContent('Language tag: Not declared → en');
    expect(r).toHaveTextContent('Applied to the running stream: its viewers keep playing.');
    await u.click(within(r).getByRole('button', { name: 'Confirm save' }));
    await waitFor(() => expect(srv.puts).toHaveLength(1));
    expect(srv.puts[0]).toMatchObject({ ifMatch: '"e1"', body: { ...RAW, audio_language: 'en' } });
    expect(await screen.findByText('Saved: applied as outputs')).toBeInTheDocument();
  });

  it('Save with no change says "Nothing to save." and opens no review', async () => {
    const { srv, u } = await openEditor();
    await u.click(save());
    expect(await screen.findByText('Nothing to save.')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Review the save' })).toBeNull();
    expect(srv.puts).toHaveLength(0);
  });

  it('Back to edit keeps the draft, and focus returns to Save', async () => {
    const { u } = await openEditor();
    await u.type(lang(), 'en');
    await u.click(save());
    await u.click(within(await findReview()).getByRole('button', { name: 'Back to edit' }));
    expect(lang()).toHaveValue('en');
    await waitFor(() => expect(save()).toHaveFocus());
  });

  it('a 422 after Confirm save closes the review and places its errors by row id; the unplaced ones stay in the summary and the banner', async () => {
    const { srv, u } = await openEditor();
    srv.putAnswers.push(
      err(422, 'invalid_config', 'the config is invalid', [
        'stream "cam1": inputs[0].url: scheme "ftp" is not supported',
        'stream "cam1": something no field takes',
      ]),
    );
    await u.type(lang(), 'en');
    await saveAndConfirm(u);
    await screen.findByRole('heading', { name: '2 problems to fix before saving' });
    expect(screen.queryByRole('region', { name: 'Review the save' })).toBeNull();
    expect(screen.getByRole('textbox', { name: 'Input 1 URL' })).toHaveAccessibleDescription(
      expect.stringContaining('scheme "ftp" is not supported'),
    );
    expect(screen.getAllByText(/something no field takes/).length).toBeGreaterThanOrEqual(2);
  });

  it('TEMPLATE_FIRST refuses at the first press, with no review', async () => {
    const { srv, u } = await openEditor();
    await u.click(sw('DASH'));
    const tpl = screen.getByRole('combobox', { name: 'Template' });
    await u.clear(tpl);
    await u.type(tpl, 'prot');
    await u.click(save());
    expect(await screen.findByRole('alert')).toHaveTextContent(TEMPLATE_FIRST);
    expect(screen.queryByRole('region', { name: 'Review the save' })).toBeNull();
    expect(srv.puts).toHaveLength(0);
  });

  it('an inherited unit written opens the review with its stop-inheriting text; Keep inheriting outputs drops the unit; with nothing left the review closes with "Nothing to save: every unit keeps inheriting."', async () => {
    const { srv, u } = await openEditor();
    await u.click(sw('DASH'));
    await u.click(save());
    const r = await findReview();
    await u.click(within(r).getByRole('button', { name: 'Keep inheriting outputs' }));
    expect(await screen.findByText('Nothing to save: every unit keeps inheriting.')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Review the save' })).toBeNull();
    expect(sw('DASH')).not.toBeChecked();
    expect(srv.puts).toHaveLength(0);
  });

  it('Keep inheriting with another change left shows the review again without the unit', async () => {
    const { srv, u } = await openEditor();
    await u.click(sw('DASH'));
    await u.type(lang(), 'en');
    await u.click(save());
    await u.click(within(await findReview()).getByRole('button', { name: 'Keep inheriting outputs' }));
    const r = await findReview();
    expect(r).not.toHaveTextContent('stop inheriting outputs');
    await u.click(within(r).getByRole('button', { name: 'Confirm save' }));
    await waitFor(() => expect(srv.puts).toHaveLength(1));
    expect(srv.puts[0]?.body).toEqual({ ...RAW, audio_language: 'en' });
  });

  it('a template change opens the review with the template lines', async () => {
    const { srv, u } = await openEditor();
    const tpl = screen.getByRole('combobox', { name: 'Template' });
    await u.clear(tpl);
    await u.type(tpl, 'prot');
    await u.click(save());
    const r = await findReview();
    expect(r).toHaveTextContent(
      'This stream inherits thumbnail, dvr, outputs from cams. After the change they come from prot.',
    );
    expect(r).toHaveTextContent('This stream may no longer require a play token, and its SRT passphrase may go.');
    expect(r).toHaveTextContent('The server decides how this applies');
    await u.click(within(r).getByRole('button', { name: 'Confirm save' }));
    await waitFor(() => expect(srv.puts).toHaveLength(1));
    expect(srv.puts[0]?.body).toEqual({ ...RAW, template: 'prot' });
  });

  it('a 412 after Confirm save opens the merge; Overwrite with mine opens the review against the fresh record, whose ETag the next Confirm sends', async () => {
    const { srv, u } = await openEditor();
    srv.putAnswers.push(err(412, 'precondition_failed', 'no match'));
    srv.raw = { ...RAW, disabled: true };
    srv.etag = '"e9"';
    await u.type(lang(), 'en');
    await saveAndConfirm(u);
    const dlg = await screen.findByRole('dialog', { name: 'Changed since you opened it' });
    expect((within(dlg).getByLabelText('Stored') as HTMLTextAreaElement).value).toContain('"disabled": true');
    expect((within(dlg).getByLabelText('Yours') as HTMLTextAreaElement).value).toContain('"audio_language": "en"');
    await u.click(within(dlg).getByRole('button', { name: 'Overwrite with mine' }));
    const r = await findReview();
    // Against the fresh record: enabling it again is part of what changes.
    expect(r).toHaveTextContent('Disabled: On → Off');
    await u.click(within(r).getByRole('button', { name: 'Confirm save' }));
    await waitFor(() => expect(srv.puts).toHaveLength(2));
    expect(srv.puts[1]?.ifMatch).toBe('"e9"');
  });

  it("Overwrite with mine's review keeps the warnings and has no behind note: it is judged against the record the merge showed", async () => {
    const masked = 'rtsp://xxxxx@cam.example/1';
    const two = { ...RAW, inputs: [{ url: masked }, { url: masked }] };
    const { srv, u } = await openEditor({ raw: two, resolved: { ...RESOLVED, inputs: two.inputs } });
    srv.putAnswers.push(err(412, 'precondition_failed', 'no match'));
    srv.raw = { ...two, disabled: true };
    srv.etag = '"e9"';
    await u.click(screen.getByRole('button', { name: 'Remove input 2' }));
    await u.click(save());
    const first = await findReview();
    const warning = /This URL showed 2 times when loaded/;
    expect(first).toHaveTextContent(warning);
    await u.click(within(first).getByRole('button', { name: 'Confirm save' }));
    const dlg = await screen.findByRole('dialog', { name: 'Changed since you opened it' });
    await u.click(within(dlg).getByRole('button', { name: 'Overwrite with mine' }));
    const r = await findReview();
    expect(r).toHaveTextContent(warning);
    expect(r).not.toHaveTextContent(BEHIND_NOTE);
  });

  it('412: Discard mine drops the edit and reads the stored document again', async () => {
    const { srv, u } = await openEditor();
    srv.putAnswers.push(err(412, 'precondition_failed', 'no match'));
    await u.type(lang(), 'xx');
    await saveAndConfirm(u);
    const dlg = await screen.findByRole('dialog', { name: 'Changed since you opened it' });
    srv.raw = { ...RAW, audio_language: 'en' };
    srv.etag = '"e9"';
    await u.click(within(dlg).getByRole('button', { name: 'Discard mine' }));
    await waitFor(() => expect(lang()).toHaveValue('en'));
    expect(srv.puts).toHaveLength(1);
  });

  it('a 409 config_changed after Confirm save offers Reload from disk', async () => {
    const { srv, u } = await openEditor();
    srv.putAnswers.push(err(409, 'config_changed', 'the config file changed on disk; reload first'));
    await u.type(lang(), 'en');
    await saveAndConfirm(u);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('The config file changed on disk');
    await u.click(within(alert).getByRole('button', { name: 'Reload from disk' }));
    const dlg = await screen.findByRole('dialog', { name: 'Reload the config from disk?' });
    expect(dlg).toHaveTextContent('Your unsaved edits to audio_language are lost.');
    await u.click(within(dlg).getByRole('button', { name: 'Reload from disk' }));
    await waitFor(() => expect(srv.calls.some((c) => c.method === 'POST' && c.path === '/api/v1/reload')).toBe(true));
    expect(await screen.findByText('Reloaded the config from disk')).toBeInTheDocument();
    await waitFor(() => expect(lang()).toHaveValue(''));
  });

  it('saving an already-disabled stream says it stays disabled', async () => {
    const off = { ...RAW, disabled: true };
    const { srv, u } = await openEditor({ raw: off });
    srv.putAnswers.push(json(200, { stream: off, applied: 'stopped' }));
    await u.type(lang(), 'en');
    await saveAndConfirm(u);
    expect(await screen.findByText('Saved: the stream stays disabled.')).toBeInTheDocument();
  });

  it('saving a disabled stream as enabled toasts "Enabled: the stream started"', async () => {
    const off = { ...RAW, disabled: true };
    const { srv, u } = await openEditor({ raw: off });
    srv.putAnswers.push(json(200, { stream: RAW, applied: 'started' }));
    await u.click(screen.getByRole('checkbox', { name: /^Disabled/ }));
    await saveAndConfirm(u);
    await waitFor(() => expect(srv.puts).toHaveLength(1));
    expect(srv.puts[0]?.body.disabled).toBeUndefined();
    expect(await screen.findByText('Enabled: the stream started')).toBeInTheDocument();
  });

  it('in JSON, a parse error refuses Save and sends nothing; Discard changes returns to the form', async () => {
    const { srv, u } = await openEditor();
    await u.click(screen.getByRole('button', { name: 'Edit as JSON' }));
    typeJson('{ "name": "cam1", ');
    expect(screen.getByText('This is not valid JSON yet.')).toBeInTheDocument();
    expect(status()).toHaveTextContent('Unsaved changes in Advanced (JSON)');
    await u.click(save());
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The JSON has an error: fix it, or undo it, before saving.',
    );
    expect(srv.puts).toHaveLength(0);
    await u.click(screen.getByRole('button', { name: 'Back to the form' }));
    expect(screen.getByRole('alert')).toHaveTextContent(
      'The JSON has an error: fix it, or undo it, before going back to the form.',
    );
    await u.click(screen.getByRole('button', { name: 'Discard changes' }));
    expect(lang()).toHaveValue('');
    expect(status()).toHaveTextContent('No unsaved changes');
  });

  it('clearing an inherited tag writes "" and opens the review with "Language tag: en → Not declared"', async () => {
    const { srv, u } = await openEditor({ resolved: { ...RESOLVED, audio_language: 'en' } });
    expect(lang()).toHaveValue('en');
    await u.clear(lang());
    await u.click(save());
    expect(await findReview()).toHaveTextContent('Language tag: en → Not declared');
    await u.click(within(reviewRegion()).getByRole('button', { name: 'Confirm save' }));
    await waitFor(() => expect(srv.puts).toHaveLength(1));
    expect(srv.puts[0]?.body).toEqual({ ...RAW, audio_language: '' });
  });

  it('Save with no change on a stream that stores "" says "Nothing to save." (with a template, and without one)', async () => {
    for (const raw of [
      { ...RAW, audio_language: '' },
      { ...OWN, audio_language: '' },
    ] as Stream[]) {
      const { srv, u, unmount } = await openEditor({ raw, resolved: raw });
      await u.click(save());
      expect(await screen.findByText('Nothing to save.')).toBeInTheDocument();
      expect(srv.puts).toHaveLength(0);
      unmount();
      signOut('user');
    }
  });

  it('with no template, HLS on then off is not dirty (No unsaved changes, no edited mark) and Save says "Nothing to save."', async () => {
    const raw: Stream = { name: 'cam1', inputs: [{ url: 'rtsp://cam.example/1' }] };
    const { u } = await openEditor({ raw, resolved: raw });
    await u.click(sw('HLS'));
    expect(status()).toHaveTextContent('Unsaved changes in Outputs');
    await u.click(sw('HLS'));
    expect(status()).toHaveTextContent('No unsaved changes');
    const nav = screen.getByRole('navigation', { name: 'Sections' });
    expect(within(nav).queryByText('edited')).toBeNull();
    await u.click(save());
    expect(await screen.findByText('Nothing to save.')).toBeInTheDocument();
  });

  it('a JSON-only edit is dirty: the status reads "Unsaved changes in Advanced (JSON)", Discard changes shows, and leaving asks; JSON edited back to the stored document is not dirty', async () => {
    const { u } = await openEditor();
    await u.click(screen.getByRole('button', { name: 'Edit as JSON' }));
    expect(status()).toHaveTextContent('No unsaved changes');
    typeJson({ ...RAW, audio_language: 'en' });
    expect(status()).toHaveTextContent('Unsaved changes in Advanced (JSON)');
    expect(screen.getByRole('button', { name: 'Discard changes' })).toBeInTheDocument();
    await u.click(screen.getByRole('link', { name: 'View stream' }));
    const ask = await screen.findByRole('dialog', { name: 'Leave without saving?' });
    await u.click(within(ask).getByRole('button', { name: 'Stay' }));
    typeJson(RAW);
    expect(status()).toHaveTextContent('No unsaved changes');
  });

  it('in JSON, "timeout_sec": "abc" is refused at Save with no request, and the summary names Input 1; Back to the form clears it and the next Save checks again', async () => {
    const { srv, u } = await openEditor();
    await u.click(screen.getByRole('button', { name: 'Edit as JSON' }));
    typeJson({ ...RAW, inputs: [{ url: 'rtsp://cam.example/1', timeout_sec: 'abc' }] } as unknown as Stream);
    await u.click(save());
    const h = await screen.findByRole('heading', { name: '1 problem to fix before saving' });
    expect(h.parentElement).toHaveTextContent('Inputs: Input 1: Start limit (s): Expected a whole number.');
    expect(srv.puts).toHaveLength(0);
    typeJson({ ...RAW, inputs: [{ url: 'rtsp://cam.example/1', timeout_sec: 7 }] });
    await u.click(screen.getByRole('button', { name: 'Back to the form' }));
    expect(screen.queryByRole('heading', { name: /problems? to fix/ })).toBeNull();
    expect(screen.getByRole('textbox', { name: 'Start limit (s)' })).toHaveValue('7');
  });

  it('Back to the form refuses on an unknown key, naming it', async () => {
    const { u } = await openEditor();
    await u.click(screen.getByRole('button', { name: 'Edit as JSON' }));
    typeJson({ ...RAW, bogus: 1 } as unknown as Stream);
    await u.click(screen.getByRole('button', { name: 'Back to the form' }));
    expect(screen.getByRole('alert')).toHaveTextContent("The form can't show bogus. Fix them here, or save from here.");
  });

  it('a stored key the form does not know is named, kept by an edit in the form, and goes to JSON and back', async () => {
    const raw = {
      ...RAW,
      inputs: [{ url: 'rtsp://cam.example/1', zz_retry: { max: 3 } }],
      zz_mode: 'low',
    } as unknown as Stream;
    const resolved = {
      ...RESOLVED,
      ...raw,
      dvr: { retention_hours: 24, zz_tier: 'cold' },
    } as unknown as Stream;
    const { srv, u } = await openEditor({ raw, resolved });
    const note = () => screen.getByText(/^This stream has settings that this console does not know: /);
    const given = () =>
      screen.queryByText(/^The template gives this stream a setting that this console does not know: /);
    // The record's own, then the template's, which no save sends while the stream inherits it.
    expect(note()).toHaveTextContent(
      'does not know: inputs[].zz_retry, zz_mode. The form keeps them as they are, and a save sends them back.',
    );
    expect(given()).toHaveTextContent(
      'does not know: dvr.zz_tier. It stays in the template, and is copied here if you edit the block it is in.',
    );
    await u.click(screen.getByRole('button', { name: 'Edit them as JSON' }));
    expect(jsonBox().value).toContain('"zz_retry"');
    expect(screen.queryByText(/that this console does not know/)).toBeNull();
    await u.click(screen.getByRole('button', { name: 'Back to the form' }));
    expect(note()).toBeInTheDocument();
    expect(status()).toHaveTextContent('No unsaved changes');

    await u.type(screen.getByRole('textbox', { name: 'Start limit (s)' }), '9');
    await u.type(screen.getByRole('textbox', { name: 'Size cap (MB)' }), '500');
    // Its unit is written here now, and the key with it.
    expect(note()).toHaveTextContent('does not know: inputs[].zz_retry, dvr.zz_tier, zz_mode.');
    expect(given()).toBeNull();
    await saveAndConfirm(u);
    await waitFor(() => expect(srv.puts).toHaveLength(1));
    expect(srv.puts[0]?.body).toEqual({
      ...raw,
      inputs: [{ url: 'rtsp://cam.example/1', timeout_sec: 9, zz_retry: { max: 3 } }],
      dvr: { retention_hours: 24, max_size_mb: 500, zz_tier: 'cold' },
    });
  });

  it('a stream whose every key the form knows has no such note; removing the row that holds one takes it away', async () => {
    const known = await openEditor();
    expect(screen.queryByText(/that this console does not know/)).toBeNull();
    known.unmount();
    signOut('user');
    const raw = {
      name: 'cam1',
      inputs: [{ url: 'rtsp://cam.example/1' }, { url: 'srt://b:1', zz: 1 }],
    } as unknown as Stream;
    const { u } = await openEditor({ raw, resolved: raw });
    expect(screen.getByText(/^This stream has a setting that this console does not know: /)).toHaveTextContent(
      'inputs[].zz. The form keeps it as it is, and a save sends it back.',
    );
    await u.click(screen.getByRole('button', { name: 'Remove input 2' }));
    expect(screen.queryByText(/that this console does not know/)).toBeNull();
    await u.click(save());
    expect(await findReview()).toHaveTextContent('Input 2 removed: srt://b:1');
  });

  it('a stored unknown key changed or taken out in JSON is an edit in the form too', async () => {
    const raw = { ...RAW, zz: { id: 1 }, transcode: { zz: 1 } } as unknown as Stream;
    const { u } = await openEditor({ raw, resolved: { ...RESOLVED, ...raw } });
    await u.click(screen.getByRole('button', { name: 'Edit as JSON' }));
    typeJson({ ...RAW, zz: { id: 2 } } as unknown as Stream);
    await u.click(screen.getByRole('button', { name: 'Back to the form' }));
    expect(status()).toHaveTextContent('Unsaved changes in General, Transcoder');
    await u.click(save());
    const r = await findReview();
    expect(r).toHaveTextContent('zz: changed');
    expect(r).toHaveTextContent('transcode.zz: removed');
    expect(r).toHaveTextContent('The server decides what this does: this console does not know zz, transcode.zz.');
  });

  it("the template's unknown keys: named while it gives them, not once the stream writes their unit without them, nor under another template", async () => {
    const resolved = {
      ...RESOLVED,
      dvr: { retention_hours: 24, zz_tier: 'cold' },
      transcode: { renditions: [{ label: 'hd', height: 720, bitrate_kbps: 1, zz: 1 }] },
    } as unknown as Stream;
    const { u } = await openEditor({ resolved });
    const given = () => screen.queryByText(/^The template gives this stream /);
    expect(given()).toHaveTextContent(
      'The template gives this stream settings that this console does not know: dvr.zz_tier, transcode.renditions[].zz. They stay in the template, and are copied here if you edit the block they are in.',
    );
    // The stream holds none of them, so its JSON shows none.
    expect(screen.queryByText(/^This stream has /)).toBeNull();
    expect(screen.queryByRole('button', { name: /^Edit (it|them) as JSON$/ })).toBeNull();
    const write = async (doc: Stream) => {
      await u.click(screen.getByRole('button', { name: 'Edit as JSON' }));
      typeJson(doc);
      await u.click(screen.getByRole('button', { name: 'Back to the form' }));
    };
    await write({ ...RAW, dvr: { retention_hours: 24 } });
    expect(given()).toHaveTextContent('does not know: transcode.renditions[].zz. It stays');
    await write({ ...RAW, dvr: { retention_hours: 24 }, transcode: { renditions: [] } });
    expect(given()).toBeNull();
    await write(RAW);
    expect(given()).not.toBeNull();
    await u.type(screen.getByRole('combobox', { name: 'Template' }), '2');
    expect(given()).toBeNull();
  });

  it("a template's unknown key in no unit only stays in the template, and one the draft holds as well is the stream's alone", async () => {
    const given = () => screen.queryByText(/^The template gives this stream /);
    const one = await openEditor({ resolved: { ...RESOLVED, zz_mode: 'low' } as unknown as Stream });
    expect(given()).toHaveTextContent(/ does not know: zz_mode\. It stays in the template\.$/);
    one.unmount();
    signOut('user');
    const two = await openEditor({
      resolved: { ...RESOLVED, zz_mode: 'low', transcode: { zz_gpu: 1 } } as unknown as Stream,
    });
    expect(given()).toHaveTextContent(/ does not know: zz_mode, transcode\.zz_gpu\. They stay in the template\.$/);
    two.unmount();
    signOut('user');
    const { u } = await openEditor({
      resolved: {
        ...RESOLVED,
        zz_mode: 'low',
        transcode: { zz_gpu: 1 },
        dvr: { retention_hours: 24, zz_tier: 'cold' },
      } as unknown as Stream,
    });
    expect(given()).toHaveTextContent(
      /\. They stay in the template, and dvr\.zz_tier is copied here if you edit the block it is in\.$/,
    );
    await u.click(screen.getByRole('button', { name: 'Edit as JSON' }));
    typeJson({ ...RAW, zz_mode: 'high' } as unknown as Stream);
    await u.click(screen.getByRole('button', { name: 'Back to the form' }));
    expect(screen.getByText(/^This stream has a setting /)).toHaveTextContent('does not know: zz_mode. The form');
    expect(given()).not.toHaveTextContent('zz_mode');
    expect(given()).toHaveTextContent('transcode.zz_gpu');
  });

  it("a stored unknown key taken out in the JSON is not named as the template's", async () => {
    const raw = { ...RAW, zz_mode: 'low' } as unknown as Stream;
    // /resolved is of the stored record: it still holds the key that the draft no longer does.
    const { u } = await openEditor({ raw, resolved: { ...RESOLVED, zz_mode: 'low' } as unknown as Stream });
    const own = () => screen.queryByText(/^This stream has a setting /);
    const given = () => screen.queryByText(/^The template gives this stream /);
    expect(own()).toHaveTextContent('does not know: zz_mode.');
    expect(given()).toBeNull();
    await u.click(screen.getByRole('button', { name: 'Edit as JSON' }));
    typeJson(RAW);
    await u.click(screen.getByRole('button', { name: 'Back to the form' }));
    expect(own()).toBeNull();
    expect(given()).toBeNull();
  });

  it('a stored unknown key taken out of the outputs, or of a push, marks the card that shows them', async () => {
    const url = 'rtmp://h/a';
    const raw = { ...OWN, outputs: { hls: true, zz: 1, push: [{ url, zz: 1 }] } } as unknown as Stream;
    const { u } = await openEditor({ raw, resolved: raw });
    const write = async (outputs: object) => {
      await u.click(screen.getByRole('button', { name: 'Edit as JSON' }));
      typeJson({ ...OWN, outputs } as unknown as Stream);
      await u.click(screen.getByRole('button', { name: 'Back to the form' }));
    };
    await write({ hls: true, push: [{ url, zz: 1 }] });
    expect(status()).toHaveTextContent(/^Unsaved changes in Outputs$/);
    await write({ hls: true, zz: 1, push: [{ url }] });
    expect(status()).toHaveTextContent(/^Unsaved changes in Push destinations$/);
  });

  it('a save goes through beside unknown keys in a copy rendition and in a watermark that is off, from the form and from the JSON', async () => {
    const raw = {
      ...OWN,
      transcode: { renditions: [{ label: 'src', copy: true, zz: 1 }], watermark: { zz: 1 } },
    } as unknown as Stream;
    const { srv, u } = await openEditor({ raw, resolved: raw });
    await u.type(lang(), 'vi');
    await saveAndConfirm(u);
    await waitFor(() => expect(srv.puts).toHaveLength(1));
    expect(srv.puts[0]?.body).toEqual({ ...raw, audio_language: 'vi' });
    await waitFor(() => expect(status()).toHaveTextContent('No unsaved changes'));
    await u.click(screen.getByRole('button', { name: 'Edit as JSON' }));
    typeJson({ ...raw, audio_language: 'en' });
    await saveAndConfirm(u);
    await waitFor(() => expect(srv.puts).toHaveLength(2));
    expect(srv.puts[1]?.body).toEqual({ ...raw, audio_language: 'en' });
  });

  it("Back to the form refuses a rung's v2.0.1 fields on an older server, naming them", async () => {
    const raw: Stream = {
      name: 'cam1',
      inputs: [{ url: 'x' }],
      transcode: { renditions: [{ label: 'hd', height: 720, bitrate_kbps: 2500 }] },
    };
    const typed = {
      ...raw,
      transcode: { renditions: [{ label: 'hd', codec: 'av1', height: 720, bitrate_kbps: 2500 }] },
    };
    const older = await openEditor({ raw, resolved: raw, old: true });
    await screen.findByText(/^This server is older than v2\.0\.1: codec, size/);
    await older.u.click(screen.getByRole('button', { name: 'Edit as JSON' }));
    typeJson(typed as Stream);
    await older.u.click(screen.getByRole('button', { name: 'Back to the form' }));
    expect(screen.getByRole('alert')).toHaveTextContent(
      "The form can't show transcode.renditions.0.codec. Fix them here, or save from here.",
    );
    older.unmount();
    signOut('user');

    const { u } = await openEditor({ raw, resolved: raw });
    await u.click(screen.getByRole('button', { name: 'Edit as JSON' }));
    typeJson(typed as Stream);
    await u.click(screen.getByRole('button', { name: 'Back to the form' }));
    expect(await screen.findByRole('combobox', { name: 'Codec' })).toHaveValue('av1');
  });

  it('in JSON with no edit, a refetch with a new stored record replaces the text and stays clean', async () => {
    const { srv, u, client } = await openEditor();
    await u.click(screen.getByRole('button', { name: 'Edit as JSON' }));
    srv.raw = { ...RAW, audio_language: 'de' };
    srv.etag = '"e7"';
    await act(() => client.invalidateQueries());
    await waitFor(() => expect(jsonBox().value).toContain('"audio_language": "de"'));
    expect(status()).toHaveTextContent('No unsaved changes');
  });

  it('in JSON with an edit, a refetch keeps the text and the pin: the behind note shows, and Confirm save sends the old ETag and opens the merge on 412', async () => {
    const { srv, u, client } = await openEditor();
    await u.click(screen.getByRole('button', { name: 'Edit as JSON' }));
    typeJson({ ...RAW, audio_language: 'en' });
    srv.raw = { ...RAW, audio_language: 'de' };
    srv.etag = '"e7"';
    await act(() => client.invalidateQueries());
    await screen.findByText(/This stream was saved elsewhere after you began/);
    expect(jsonBox().value).toContain('"audio_language": "en"');
    srv.putAnswers.push(err(412, 'precondition_failed', 'no match'));
    await u.click(save());
    const r = await findReview();
    // Against the pinned base: the other editor's de is not shown as this user's change.
    expect(r).toHaveTextContent('Language tag: Not declared → en');
    expect(r).toHaveTextContent(/This stream was saved elsewhere/);
    await u.click(within(r).getByRole('button', { name: 'Confirm save' }));
    await screen.findByRole('dialog', { name: 'Changed since you opened it' });
    expect(srv.puts[0]?.ifMatch).toBe('"e1"');
  });

  it('a JSON edit begun after the record moved is pinned at its first keystroke', async () => {
    const { srv, u, client } = await openEditor();
    await u.click(screen.getByRole('button', { name: 'Edit as JSON' }));
    srv.raw = { ...RAW, audio_language: 'de' };
    srv.etag = '"e7"';
    await act(() => client.invalidateQueries());
    await waitFor(() => expect(jsonBox().value).toContain('"de"'));
    typeJson({ ...RAW, audio_language: 'fr' });
    srv.raw = { ...RAW, audio_language: 'it' };
    srv.etag = '"e8"';
    await act(() => client.invalidateQueries());
    await screen.findByText(/This stream was saved elsewhere after you began/);
    await saveAndConfirm(u);
    await waitFor(() => expect(srv.puts).toHaveLength(1));
    expect(srv.puts[0]?.ifMatch).toBe('"e7"');
  });

  it("Edit as JSON from a dirty form takes the form's pin; Back to the form carries the JSON pin into the form's edit", async () => {
    const { srv, u, client } = await openEditor();
    await u.type(lang(), 'en');
    srv.raw = { ...RAW, audio_language: 'de' };
    srv.etag = '"e7"';
    await act(() => client.invalidateQueries());
    await screen.findByText(/This stream was saved elsewhere after you began/);
    await u.click(screen.getByRole('button', { name: 'Edit as JSON' }));
    expect(jsonBox().value).toContain('"audio_language": "en"');
    await u.click(screen.getByRole('button', { name: 'Back to the form' }));
    expect(lang()).toHaveValue('en');
    await saveAndConfirm(u);
    await waitFor(() => expect(srv.puts).toHaveLength(1));
    expect(srv.puts[0]?.ifMatch).toBe('"e1"');
  });

  it('the JSON rescue holds the pinned base and ETag, not the latest', async () => {
    const { srv, u, client, unmount } = await openEditor();
    await u.click(screen.getByRole('button', { name: 'Edit as JSON' }));
    typeJson({ ...RAW, audio_language: 'en' });
    srv.raw = { ...RAW, audio_language: 'de' };
    srv.etag = '"e7"';
    await act(() => client.invalidateQueries());
    await screen.findByText(/This stream was saved elsewhere after you began/);
    act(() => {
      location.hash = '#/streams/cam1/edit';
      signOut('expired');
    });
    unmount();
    await signInAs('editor');
    settleRescues('/streams/cam1/edit');
    const srv2 = fakeServer({ raw: { ...RAW, audio_language: 'de' }, etag: '"e7"' });
    renderUi(<StreamEdit name="cam1" />, { path: '/streams/cam1/edit' });
    await screen.findByText('Your edits from before you were signed out are back. They are not saved yet.');
    expect(jsonBox().value).toContain('"audio_language": "en"');
    await saveAndConfirm(u);
    await waitFor(() => expect(srv2.puts).toHaveLength(1));
    expect(srv2.puts[0]?.ifMatch).toBe('"e1"');
  });

  it("a save with an unnamed or repeated header row sends nothing, and the summary's line focuses that row's name; Edit as JSON refuses too", async () => {
    const raw: Stream = { ...RAW, inputs: [{ url: 'http://cam.example/1.m3u8', headers: { 'X-A': 'xxxxx' } }] };
    const { srv, u } = await openEditor({ raw, resolved: { ...RESOLVED, inputs: raw.inputs } });
    await u.click(screen.getByText('Advanced options for input 1'));
    await u.click(screen.getByRole('button', { name: 'Add header' }));
    await u.type(screen.getByLabelText('Value of header 2'), 'v2');
    await u.click(screen.getByRole('button', { name: 'Add header' }));
    await u.type(screen.getByRole('textbox', { name: 'Header name 3' }), 'x-A');
    await u.type(screen.getByLabelText('Value of header 3'), 'v3');
    const details = screen.getByText('Advanced options for input 1').closest('details') as HTMLDetailsElement;
    await u.click(screen.getByText('Advanced options for input 1'));
    expect(details.open).toBe(false);
    await u.click(save());
    const h = await screen.findByRole('heading', { name: '2 problems to fix before saving' });
    expect(srv.puts).toHaveLength(0);
    const summary = h.parentElement as HTMLElement;
    expect(summary).toHaveTextContent('Inputs: Input 1: Header name 2: Give the header a name, or remove the row.');
    expect(summary).toHaveTextContent('Inputs: Input 1: Header name 3: x-A is already a header of this input.');
    details.open = false;
    await u.click(within(summary).getByRole('button', { name: /Header name 3/ }));
    expect(details.open).toBe(true);
    expect(screen.getByRole('textbox', { name: 'Header name 3' })).toHaveFocus();
    await u.click(screen.getByRole('button', { name: 'Edit as JSON' }));
    expect(screen.getByText('Fix these before editing as JSON.')).toBeInTheDocument();
    expect(srv.puts).toHaveLength(0);
  });

  it('after a 412, the merge view shows typed header values, the typed passphrase and a typed push key as (replaced); a stored push URL shows as it is', async () => {
    const stored: Stream = {
      name: 'cam1',
      inputs: [{ url: 'http://cam.example/1.m3u8', headers: { 'X-A': 'xxxxx' } }],
      outputs: { srt: true, srt_passphrase: 'xxxxx', push: [{ url: 'rtmp://p.example/live/abxxxxx' }] },
    };
    const { srv, u } = await openEditor({ raw: stored, resolved: stored });
    srv.putAnswers.push(err(412, 'precondition_failed', 'no match'));
    await u.click(screen.getByText('Advanced options for input 1'));
    await u.click(screen.getByRole('button', { name: 'Add header' }));
    await u.type(screen.getByRole('textbox', { name: 'Header name 2' }), 'X-B');
    await u.type(screen.getByLabelText('Value of header 2'), 'HeaderSecret77');
    const prot = screen.getByRole('region', { name: 'Play protection' });
    await u.click(within(prot).getByRole('button', { name: 'Replace' }));
    await u.type(screen.getByLabelText('SRT passphrase'), 'PassSecret7788');
    await u.click(screen.getByRole('button', { name: 'Add push destination' }));
    await u.type(screen.getByRole('textbox', { name: 'Push 2 URL' }), 'rtmp://q.example/live/KeySecret99');
    await saveAndConfirm(u);
    const dlg = await screen.findByRole('dialog', { name: 'Changed since you opened it' });
    const texts = [
      dlg.innerHTML,
      ...[...dlg.querySelectorAll<HTMLTextAreaElement | HTMLInputElement>('textarea, input')].map((e) => e.value),
    ].join('\n');
    for (const secret of ['HeaderSecret77', 'PassSecret7788', 'KeySecret99']) expect(texts).not.toContain(secret);
    const mine = (within(dlg).getByLabelText('Yours') as HTMLTextAreaElement).value;
    expect(mine).toContain('"X-B": "(replaced)"');
    expect(mine).toContain('"srt_passphrase": "(replaced)"');
    expect(mine).toContain('rtmp://q.example/live/Kexxxxx (replaced)');
    expect(mine).toContain('"url": "rtmp://p.example/live/abxxxxx"');
  });

  it('saving after a template edit refreshes /resolved and the inherited marks', async () => {
    const { srv, u } = await openEditor();
    const tpl = screen.getByRole('combobox', { name: 'Template' });
    await u.clear(tpl);
    await u.type(tpl, 'prot');
    const count = (p: string) => srv.calls.filter((c) => c.method === 'GET' && c.path === p).length;
    const before = count('/api/v1/streams/cam1/resolved');
    srv.resolved = { name: 'cam1', template: 'prot', inputs: RAW.inputs, outputs: {}, dvr: { retention_hours: 1 } };
    await saveAndConfirm(u);
    await waitFor(() => expect(count('/api/v1/streams/cam1/resolved')).toBeGreaterThan(before));
    await waitFor(() =>
      expect(screen.getByRole('region', { name: 'Recording (DVR)' })).toHaveTextContent('inherited from prot'),
    );
  });
});
