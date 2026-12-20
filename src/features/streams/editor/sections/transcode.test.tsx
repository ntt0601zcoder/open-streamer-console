import { render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Stream } from '../../../../api/queries';
import { signOut } from '../../../../api/session';
import { findReview, openEditor, saveAndConfirm, testModel } from '../../../../test/editor';
import { json } from '../../../../test/http';
import { fromDoc } from '../draft';
import { TranscoderSection } from './Transcoder';

vi.mock('../../../../ui/CodeEditor', () => import('../../../../test/editorMocks').then((m) => m.codeEditor));
vi.mock('../../../../ui/DiffView', () => import('../../../../test/editorMocks').then((m) => m.diffView));

afterEach(() => {
  signOut('user');
  history.replaceState(null, '', location.pathname);
});

type Rung = NonNullable<NonNullable<Stream['transcode']>['renditions']>[number];

const region = (name: string) => screen.getByRole('region', { name });
const rungs = () => [...document.querySelectorAll<HTMLElement>('[data-rung]')];
const rung = (n: number) => {
  const r = rungs()[n - 1];
  if (r === undefined) throw new Error(`no rendition ${n}`);
  return r;
};
const details = (n: number) => rung(n).querySelector('details') as HTMLDetailsElement;
const field = (n: number, name: string) => within(rung(n)).getByRole('textbox', { name }) as HTMLInputElement;
const select = (n: number, name: string) => within(rung(n)).getByRole('combobox', { name }) as HTMLSelectElement;
const optionTexts = (s: HTMLSelectElement) => [...s.options].map((o) => o.textContent);
const addRendition = () => screen.getByRole('button', { name: 'Add rendition' });
const err422 = (errors: string[]) =>
  json(422, { error: { code: 'invalid_config', message: 'the config is invalid', errors } });

const hd: Rung = { label: 'hd', height: 1080, bitrate_kbps: 4500 };
const sd: Rung = { label: 'sd', height: 480, bitrate_kbps: 1200 };
/** cam1 with no template and a ladder of its own. */
const own = (transcode: NonNullable<Stream['transcode']>): Stream => ({
  name: 'cam1',
  inputs: [{ url: 'rtsp://cam.example/1' }],
  transcode,
});
const openOwn = (transcode: NonNullable<Stream['transcode']>) => {
  const s = own(transcode);
  return openEditor({ raw: s, resolved: s });
};

describe('the Transcoder section', { timeout: 20_000 }, () => {
  it('Add rendition makes 720p at 2500 kbit/s; the summary reads "720p · 720p · 2500 kbit/s"', async () => {
    const { u } = await openEditor();
    await u.click(addRendition());
    expect(rungs()).toHaveLength(1);
    expect(details(1).open).toBe(true);
    expect(within(rung(1)).getByText('720p · 720p · 2500 kbit/s')).toBeInTheDocument();
    expect(field(1, 'Label')).toHaveValue('720p');
    expect(field(1, 'Height (px)')).toHaveValue('720');
    expect(field(1, 'Bitrate (kbit/s)')).toHaveValue('2500');
    expect(select(1, 'Quality preset')).toHaveValue('720p');
    expect(field(1, 'Label')).toHaveFocus();
    expect(region('Transcoder')).toHaveTextContent(
      'Each rendition is served as <name>_<label>. No rendition: the source is served as it comes.',
    );
  });

  it('Add rendition is never disabled; a 9th rung is refused at Save', async () => {
    const { srv, u } = await openEditor();
    for (let i = 0; i < 9; i++) await u.click(addRendition());
    expect(addRendition()).toBeEnabled();
    expect(rungs()).toHaveLength(9);
    expect(field(2, 'Label')).toHaveValue('720p-2');
    await u.click(screen.getByRole('button', { name: 'Save' }));
    const h = await screen.findByRole('heading', { name: '1 problem to fix before saving' });
    expect(h.parentElement).toHaveTextContent('Transcoder: Renditions: At most 8 renditions.');
    expect(srv.puts).toHaveLength(0);
  });

  it('choosing 1080p fills height and bitrate; editing height shows Custom', async () => {
    const { u } = await openEditor();
    await u.click(addRendition());
    await u.selectOptions(select(1, 'Quality preset'), '1080p');
    expect(field(1, 'Height (px)')).toHaveValue('1080');
    expect(field(1, 'Bitrate (kbit/s)')).toHaveValue('4500');
    expect(field(1, 'Label')).toHaveValue('720p');
    await u.type(field(1, 'Height (px)'), '0');
    expect(select(1, 'Quality preset')).toHaveValue('custom');
    expect(field(1, 'Bitrate (kbit/s)')).toHaveValue('4500');
  });

  it('choosing Custom keeps the height and bitrate, shows Custom and leaves the focus on the select', async () => {
    const { u } = await openEditor();
    await u.click(addRendition());
    const preset = select(1, 'Quality preset');
    await u.selectOptions(preset, 'custom');
    expect(preset).toHaveValue('custom');
    expect(preset).toHaveFocus();
    expect(field(1, 'Height (px)')).toHaveValue('720');
    expect(field(1, 'Bitrate (kbit/s)')).toHaveValue('2500');
    await u.selectOptions(preset, '480p');
    expect(preset).toHaveValue('480p');
    expect(field(1, 'Height (px)')).toHaveValue('480');
  });

  it("typing a label equal to another rung's keeps both rungs; Save marks the later one", async () => {
    const { u } = await openEditor();
    await u.click(addRendition());
    await u.click(addRendition());
    await u.clear(field(2, 'Label'));
    await u.type(field(2, 'Label'), '720p');
    expect(rungs()).toHaveLength(2);
    await u.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByRole('heading', { name: '1 problem to fix before saving' });
    expect(field(2, 'Label')).toHaveAttribute('aria-invalid', 'true');
    expect(field(2, 'Label')).toHaveAccessibleDescription(expect.stringContaining('720p is already the label'));
    expect(field(1, 'Label')).not.toHaveAttribute('aria-invalid');
  });

  it('Copy hides and clears the other fields', async () => {
    const { srv, u } = await openOwn({
      renditions: [{ ...hd, preset: 'fast', encoder: 'nvenc', no_fallback: true, b_frames: 2 }],
    });
    await u.click(within(rung(1)).getByText(/^hd · 1080p/));
    await u.click(within(rung(1)).getByRole('checkbox', { name: 'Copy of the source (no encode)' }));
    expect(within(rung(1)).queryByRole('textbox', { name: 'Height (px)' })).toBeNull();
    expect(within(rung(1)).queryByRole('combobox', { name: 'Encoder' })).toBeNull();
    expect(within(rung(1)).getByText('hd · copy of the source')).toBeInTheDocument();
    await saveAndConfirm(u);
    await waitFor(() => expect(srv.puts).toHaveLength(1));
    expect(srv.puts[0]?.body.transcode).toEqual({ renditions: [{ label: 'hd', copy: true }] });
  });

  it('Move up/down reorders; Remove the last with a template writes renditions: []', async () => {
    const raw: Stream = { name: 'cam1', template: 'cams', inputs: [{ url: 'x' }], transcode: { renditions: [hd, sd] } };
    const { srv, u } = await openEditor({ raw, resolved: raw });
    await u.click(screen.getByRole('button', { name: 'Move rendition 2 up' }));
    expect(within(rung(1)).getByText(/^sd · 480p/)).toBeInTheDocument();
    await u.click(screen.getByRole('button', { name: 'Move rendition 1 down' }));
    expect(within(rung(1)).getByText(/^hd · 1080p/)).toBeInTheDocument();
    await u.click(screen.getByRole('button', { name: 'Remove rendition 2' }));
    await u.click(screen.getByRole('button', { name: 'Remove rendition 1' }));
    expect(rungs()).toHaveLength(0);
    expect(region('Transcoder')).toHaveTextContent("No ladder: the template's ladder is not used.");
    expect(addRendition()).toHaveFocus();
    await saveAndConfirm(u);
    await waitFor(() => expect(srv.puts).toHaveLength(1));
    expect(srv.puts[0]?.body.transcode).toEqual({ renditions: [] });
  });

  it('a ladder inherited as none says the stream is passed through; an inherited ladder that the console could not read says nothing', async () => {
    const raw: Stream = { name: 'cam1', template: 'cams', inputs: [{ url: 'x' }] };
    const first = await openEditor({ raw, resolved: raw });
    expect(region('Transcoder')).toHaveTextContent('No renditions: the stream is passed through.');
    first.unmount();
    signOut('user');

    render(<TranscoderSection model={testModel({ base: raw, draft: fromDoc(raw), resolved: undefined })} />);
    expect(rungs()).toHaveLength(0);
    expect(region('Transcoder')).not.toHaveTextContent('passed through');
    expect(region('Transcoder')).not.toHaveTextContent("the template's ladder is not used");
  });

  it('the Advanced options under the ladder are one closed details holding the rebuild hint', async () => {
    await openOwn({ renditions: [hd] });
    const adv = within(region('Transcoder')).getByText('Advanced options').closest('details') as HTMLDetailsElement;
    expect(adv.open).toBe(false);
    expect(adv.querySelector('.editor-adv-body')).toHaveTextContent(
      'Changing the ladder or the audio rebuilds the stream: its viewers reconnect.',
    );
  });

  it("after Move rendition 2 up, rung 1's details are open if rung 2's were, and focus is on Move rendition 1 down", async () => {
    const { u } = await openOwn({ renditions: [hd, sd] });
    await u.click(within(rung(2)).getByText(/^sd · 480p/));
    expect(details(2).open).toBe(true);
    expect(details(1).open).toBe(false);
    await u.click(screen.getByRole('button', { name: 'Move rendition 2 up' }));
    expect(details(1).open).toBe(true);
    expect(details(2).open).toBe(false);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Move rendition 1 down' })).toHaveFocus());
  });

  it('NVENC shows "Fail instead of falling back to x264"; x264 hides and clears it', async () => {
    const { u } = await openEditor();
    await u.click(addRendition());
    const fb = () => within(rung(1)).queryByRole('checkbox', { name: 'Fail instead of falling back to x264' });
    expect(fb()).toBeNull();
    await u.selectOptions(select(1, 'Encoder'), 'nvenc');
    await u.click(fb() as HTMLElement);
    expect(fb()).toBeChecked();
    await u.selectOptions(select(1, 'Encoder'), 'x264');
    expect(fb()).toBeNull();
    await u.selectOptions(select(1, 'Encoder'), 'nvenc');
    expect(fb()).not.toBeChecked();
    // The preset suggestions follow the encoder.
    const list = document.getElementById(
      (within(rung(1)).getByRole('combobox', { name: 'Encoder preset' }) as HTMLInputElement).getAttribute('list') ??
        '',
    ) as HTMLDataListElement;
    expect([...list.options].map((o) => o.value)).toEqual(['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7']);
  });

  it('B-frames offers Encoder default (2), None, 1, 2 and 3; a stored 4 shows as "4 (as stored)"', async () => {
    const { u } = await openOwn({ renditions: [{ ...hd, b_frames: 4 }] });
    await u.click(within(rung(1)).getByText(/^hd · 1080p/));
    const b = select(1, 'B-frames');
    expect(optionTexts(b)).toEqual(['Encoder default (2)', 'None', '1', '2', '3', '4 (as stored)']);
    expect(b).toHaveValue('4');
  });

  it('audio: Copy hides the three controls; without a rung and with an audio unit, Save gives the hint', async () => {
    const first = await openOwn({ renditions: [hd] });
    const u = first.u;
    const tr = region('Transcoder');
    expect(within(tr).getByRole('textbox', { name: 'Audio bitrate (kbit/s)' })).toBeInTheDocument();
    await u.click(within(tr).getByRole('checkbox', { name: "Copy the source's audio" }));
    expect(within(tr).queryByRole('textbox', { name: 'Audio bitrate (kbit/s)' })).toBeNull();
    expect(within(tr).queryByRole('combobox', { name: 'Channels' })).toBeNull();
    expect(within(tr).queryByRole('combobox', { name: 'Sample rate' })).toBeNull();
    first.unmount();
    signOut('user');

    const { srv, u: u2 } = await openOwn({ audio: { bitrate_kbps: 96 } });
    await u2.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByRole('heading', { name: '1 problem to fix before saving' });
    expect(region('Transcoder')).toHaveTextContent(
      'Without a ladder the audio can only be copied. Add a copy rendition to keep the source video.',
    );
    expect(srv.puts).toHaveLength(0);
  });

  it(`without a rung and without an audio unit, the audio block reads "No transcoder: the source's audio passes as it comes." and shows no hint`, async () => {
    const s: Stream = { name: 'cam1', inputs: [{ url: 'x' }] };
    await openEditor({ raw: s, resolved: s });
    const tr = region('Transcoder');
    expect(tr).toHaveTextContent(
      "No transcoder: the source's audio passes as it comes. Add a rendition to set the audio.",
    );
    expect(within(tr).queryByRole('checkbox', { name: "Copy the source's audio" })).toBeNull();
    expect(tr).not.toHaveTextContent('Without a ladder');
  });

  it(`without an own rung and with the template's encoded audio, the switch shows, and Save gives "The template's audio is encoded: turn Copy the source's audio on."; turning it on writes { copy: true }`, async () => {
    const raw: Stream = { name: 'cam1', template: 'cams', inputs: [{ url: 'x' }], transcode: { renditions: [] } };
    const resolved: Stream = { ...raw, transcode: { renditions: [], audio: { bitrate_kbps: 96 } } };
    const { srv, u } = await openEditor({ raw, resolved });
    const tr = region('Transcoder');
    const sw = within(tr).getByRole('checkbox', { name: "Copy the source's audio" });
    expect(sw).not.toBeChecked();
    expect(within(tr).queryByRole('textbox', { name: 'Audio bitrate (kbit/s)' })).toBeNull();
    await u.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByRole('heading', { name: '1 problem to fix before saving' });
    expect(tr).toHaveTextContent("The template's audio is encoded: turn Copy the source's audio on.");
    await u.click(sw);
    await saveAndConfirm(u);
    await waitFor(() => expect(srv.puts).toHaveLength(1));
    expect(srv.puts[0]?.body.transcode).toEqual({ renditions: [], audio: { copy: true } });
  });

  it('Channels offers Default (stereo), 1 (mono), 2 (stereo), 6 (5.1) and 8 (7.1); Sample rate offers Default (48000 Hz), 44100 Hz and 48000 Hz; the Peak hint reads "Empty or 0: the same as the bitrate."; the Encoder select reads "Default (x264)"', async () => {
    const { u } = await openOwn({ renditions: [hd] });
    const tr = region('Transcoder');
    expect(optionTexts(within(tr).getByRole('combobox', { name: 'Channels' }) as HTMLSelectElement)).toEqual([
      'Default (stereo)',
      '1 (mono)',
      '2 (stereo)',
      '6 (5.1)',
      '8 (7.1)',
    ]);
    expect(optionTexts(within(tr).getByRole('combobox', { name: 'Sample rate' }) as HTMLSelectElement)).toEqual([
      'Default (48000 Hz)',
      '44100 Hz',
      '48000 Hz',
    ]);
    expect(within(tr).getByRole('textbox', { name: 'Audio bitrate (kbit/s)' })).toHaveAccessibleDescription(
      'Empty or 0: 128 kbit/s.',
    );
    await u.click(within(rung(1)).getByText(/^hd · 1080p/));
    expect(field(1, 'Peak bitrate (kbit/s)')).toHaveAccessibleDescription('Empty or 0: the same as the bitrate.');
    expect(select(1, 'Encoder').selectedOptions[0]?.textContent).toBe('Default (x264)');
    expect(
      within(rung(1)).getByRole('combobox', { name: 'Encoder preset' }) as HTMLInputElement,
    ).toHaveAccessibleDescription('Empty: veryfast for x264, p4 for NVENC.');
  });

  it('a stored 32000 Hz shows as "32000 (as stored)" and saves unchanged', async () => {
    const { srv, u } = await openOwn({ renditions: [hd], audio: { sample_rate: 32000, channels: 3 } });
    const tr = region('Transcoder');
    const rate = within(tr).getByRole('combobox', { name: 'Sample rate' }) as HTMLSelectElement;
    expect(rate.selectedOptions[0]?.textContent).toBe('32000 (as stored)');
    const ch = within(tr).getByRole('combobox', { name: 'Channels' }) as HTMLSelectElement;
    expect(ch.selectedOptions[0]?.textContent).toBe('3 (as stored)');
    await u.type(screen.getByRole('textbox', { name: 'Language tag' }), 'en');
    await u.click(screen.getByRole('button', { name: 'Save' }));
    const r = await findReview();
    expect(r).toHaveTextContent('The transcoder can encode 1, 2, 6 or 8 channels.');
    await u.click(within(r).getByRole('button', { name: 'Confirm save' }));
    await waitFor(() => expect(srv.puts).toHaveLength(1));
    expect(srv.puts[0]?.body.transcode?.audio).toEqual({ sample_rate: 32000, channels: 3 });
  });

  it("a 422 at transcode.renditions.1.height marks Height (px) of rung 2, and the summary's line opens it", async () => {
    const { srv, u } = await openOwn({ renditions: [hd, sd] });
    srv.putAnswers.push(
      err422(['stream "cam1": transcode.renditions[1].height: 480, want an even height from 2 to 4320']),
    );
    await u.type(screen.getByRole('textbox', { name: 'Language tag' }), 'en');
    await saveAndConfirm(u);
    const h = await screen.findByRole('heading', { name: '1 problem to fix before saving' });
    await waitFor(() => expect(details(2).open).toBe(true));
    expect(field(2, 'Height (px)')).toHaveAttribute('aria-invalid', 'true');
    details(2).open = false;
    await u.click(within(h.parentElement as HTMLElement).getByRole('button', { name: /Rendition 2: Height \(px\)/ }));
    expect(details(2).open).toBe(true);
    expect(field(2, 'Height (px)')).toHaveFocus();
  });

  it('a transcode check error shows at the top of the card', async () => {
    const { srv, u } = await openOwn({ renditions: [hd] });
    srv.putAnswers.push(
      err422(['stream "cam1": check: transcode: encoding needs the transcoder, which is not configured']),
    );
    await u.type(screen.getByRole('textbox', { name: 'Language tag' }), 'en');
    await saveAndConfirm(u);
    await waitFor(() =>
      expect(within(region('Transcoder')).getByRole('alert')).toHaveTextContent(
        'encoding needs the transcoder, which is not configured',
      ),
    );
  });

  it('each unit has its own mark and Reset to template', async () => {
    const raw: Stream = {
      name: 'cam1',
      template: 'cams',
      inputs: [{ url: 'x' }],
      transcode: { renditions: [hd], audio: { copy: true } },
    };
    const { srv, u } = await openEditor({ raw, resolved: raw });
    const tr = region('Transcoder');
    expect(within(tr).getByRole('button', { name: 'Reset to template (Renditions)' })).toBeInTheDocument();
    await u.click(within(tr).getByRole('button', { name: 'Reset to template (Audio)' }));
    expect(tr).toHaveTextContent('This comes from cams after the save. Its values show then.');
    expect(rungs()).toHaveLength(1);
    await saveAndConfirm(u);
    await waitFor(() => expect(srv.puts).toHaveLength(1));
    expect(srv.puts[0]?.body.transcode).toEqual({ renditions: [hd] });
  });
});
