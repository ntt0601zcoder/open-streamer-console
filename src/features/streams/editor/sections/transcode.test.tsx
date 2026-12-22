import { render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Stream } from '../../../../api/queries';
import { signOut } from '../../../../api/session';
import { findReview, openEditor, saveAndConfirm, testModel } from '../../../../test/editor';
import { json } from '../../../../test/http';
import { fromDoc, type RungRow } from '../draft';
import { changeCodec, rungSummary, TranscoderSection } from './Transcoder';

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
  it('Add rendition makes 720p at 2500 kbit/s; the summary reads "720p · auto×720 · 2500 kbit/s"', async () => {
    const { u } = await openEditor();
    await u.click(addRendition());
    expect(rungs()).toHaveLength(1);
    expect(details(1).open).toBe(true);
    expect(within(rung(1)).getByText('720p · auto×720 · 2500 kbit/s')).toBeInTheDocument();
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
    await u.click(within(rung(1)).getByText(/^hd · auto×1080/));
    await u.click(within(rung(1)).getByRole('checkbox', { name: 'Copy of the source (no encode)' }));
    expect(within(rung(1)).queryByRole('textbox', { name: 'Height (px)' })).toBeNull();
    expect(within(rung(1)).queryByRole('combobox', { name: 'Encoder' })).toBeNull();
    expect(within(rung(1)).getByText('hd · copy of the source')).toBeInTheDocument();
    await saveAndConfirm(u);
    await waitFor(() => expect(srv.puts).toHaveLength(1));
    expect(srv.puts[0]?.body.transcode).toEqual({ renditions: [{ label: 'hd', copy: true }] });
  });

  it('Copy on, and the watermark Off, clear what their block sets, an unknown key included, and the review says so', async () => {
    const { srv, u } = await openOwn({
      renditions: [{ ...hd, zz: 1 } as Rung],
      audio: { bitrate_kbps: 96, zz: 1 } as object,
      watermark: { text: 'a', zz: 1 } as object,
    });
    await u.click(within(rung(1)).getByText(/^hd · auto×1080/));
    await u.click(within(rung(1)).getByRole('checkbox', { name: 'Copy of the source (no encode)' }));
    await u.click(screen.getByRole('checkbox', { name: "Copy the source's audio" }));
    await u.click(within(region('Watermark')).getByRole('radio', { name: 'Off' }));
    const r = await saveAndConfirm(u);
    for (const line of ['Rendition 1: zz: removed', 'transcode.audio.zz: removed', 'transcode.watermark.zz: removed'])
      expect(r).toHaveTextContent(line);
    await waitFor(() => expect(srv.puts).toHaveLength(1));
    expect(srv.puts[0]?.body.transcode).toEqual({ renditions: [{ label: 'hd', copy: true }], audio: { copy: true } });
  });

  it('Move up/down reorders; Remove the last with a template writes renditions: []', async () => {
    const raw: Stream = { name: 'cam1', template: 'cams', inputs: [{ url: 'x' }], transcode: { renditions: [hd, sd] } };
    const { srv, u } = await openEditor({ raw, resolved: raw });
    await u.click(screen.getByRole('button', { name: 'Move rendition 2 up' }));
    expect(within(rung(1)).getByText(/^sd · auto×480/)).toBeInTheDocument();
    await u.click(screen.getByRole('button', { name: 'Move rendition 1 down' }));
    expect(within(rung(1)).getByText(/^hd · auto×1080/)).toBeInTheDocument();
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
      'Changing the ladder, the video settings or the audio rebuilds the stream: its viewers reconnect.',
    );
  });

  it("after Move rendition 2 up, rung 1's details are open if rung 2's were, and focus is on Move rendition 1 down", async () => {
    const { u } = await openOwn({ renditions: [hd, sd] });
    await u.click(within(rung(2)).getByText(/^sd · auto×480/));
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
    // The presets follow the encoder; one the new encoder lacks goes back to its default.
    const preset = () => select(1, 'Encoder preset');
    expect(optionTexts(preset())).toEqual(['Default (p4)', 'p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7']);
    await u.selectOptions(preset(), 'p5');
    await u.selectOptions(select(1, 'Encoder'), 'x264');
    expect(preset()).toHaveValue('');
    expect(optionTexts(preset())[0]).toBe('Default (veryfast)');
  });

  it('B-frames offers Encoder default (2), None, 1, 2 and 3; a stored 4 shows as "4 (as stored)"', async () => {
    const { u } = await openOwn({ renditions: [{ ...hd, b_frames: 4 }] });
    await u.click(within(rung(1)).getByText(/^hd · auto×1080/));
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
    await u.click(within(rung(1)).getByText(/^hd · auto×1080/));
    expect(field(1, 'Peak bitrate (kbit/s)')).toHaveAccessibleDescription('Empty or 0: the same as the bitrate.');
    expect(select(1, 'Encoder').selectedOptions[0]?.textContent).toBe('Default (x264)');
    expect(select(1, 'Encoder preset').selectedOptions[0]?.textContent).toBe('Default (veryfast)');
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

  /** cam1 with one rung, its details open. */
  const openRung = async (r: Partial<Rung> = {}) => {
    const { srv, u } = await openOwn({ renditions: [{ ...hd, ...r }] });
    details(1).open = true;
    return { srv, u };
  };
  const has = (role: string, name: string) => within(rung(1)).queryByRole(role, { name }) !== null;

  it('changing the codec to AV1 hides Level and B-frames and resets what AV1 lacks, with the note', async () => {
    const { srv, u } = await openRung({ encoder: 'x264', preset: 'fast', profile: 'main', level: '4.0', b_frames: 2 });
    expect(optionTexts(select(1, 'Codec'))).toEqual(['H.264 (default)', 'H.265 (HEVC)', 'AV1']);
    expect(optionTexts(select(1, 'Level'))).toEqual([
      'Auto',
      '3.0',
      '3.1',
      '3.2',
      '4.0',
      '4.1',
      '4.2',
      '5.0',
      '5.1',
      '5.2',
    ]);
    await u.selectOptions(select(1, 'Profile'), 'high');
    await u.selectOptions(select(1, 'Codec'), 'av1');
    expect(has('combobox', 'Level')).toBe(false);
    expect(has('combobox', 'B-frames')).toBe(false);
    expect(optionTexts(select(1, 'Encoder'))).toEqual(['Default (SVT-AV1)', 'SVT-AV1', 'NVENC']);
    expect(select(1, 'Encoder')).toHaveValue('');
    expect(optionTexts(select(1, 'Encoder preset'))[0]).toBe('Default (10)');
    expect(select(1, 'Encoder preset')).toHaveAccessibleDescription('Below 8 is rarely real time.');
    expect(optionTexts(select(1, 'Profile'))).toEqual(['Default (main)', 'Main']);
    const note = 'Codec changed: encoder, preset, profile, level and B-frames went back to their defaults.';
    expect(within(rung(1)).getByText(note).closest('[role="status"]')).not.toBeNull();
    // The next edit takes the note away.
    await u.selectOptions(select(1, 'Encoder preset'), '8');
    expect(within(rung(1)).queryByText(note)).toBeNull();
    await saveAndConfirm(u);
    await waitFor(() => expect(srv.puts).toHaveLength(1));
    expect(srv.puts[0]?.body.transcode).toEqual({ renditions: [{ ...hd, codec: 'av1', preset: '8' }] });
  });

  it('a codec change names only what went back, and says nothing when nothing did', () => {
    const r = (o: Partial<RungRow>) =>
      ({ ...fromDoc({ transcode: { renditions: [hd] } }).renditions?.[0], ...o }) as RungRow;
    const nv = changeCodec(
      r({ encoder: 'nvenc', preset: 'p5', profile: 'main', level: '4.2', noFallback: true }),
      'h265',
    );
    expect(nv.row).toMatchObject({ encoder: 'nvenc', preset: 'p5', profile: 'main', level: '', noFallback: true });
    expect(nv.note).toBe('Codec changed: level went back to its default.');
    expect(changeCodec(r({ encoder: 'x264', preset: 'fast', profile: 'high' }), 'h265').note).toBe(
      'Codec changed: encoder and profile went back to their defaults.',
    );
    expect(changeCodec(r({ encoder: 'x264', preset: 'fast', profile: 'high', level: '4.0' }), 'av1').note).toBe(
      'Codec changed: encoder, preset, profile and level went back to their defaults.',
    );
    expect(changeCodec(r({ encoder: 'nvenc' }), 'av1').note).toBeNull();
    // Nothing was set, so nothing went back.
    expect(changeCodec(r({}), 'av1').note).toBeNull();
    const b = changeCodec(r({ bframes: '2' }), 'av1');
    expect(b.row.bframes).toBe('');
    expect(b.note).toBe('Codec changed: B-frames went back to their default.');
    expect(changeCodec(r({ bframes: '2' }), 'h265').row.bframes).toBe('2');
  });

  it('a codec change turns off the fallback switch that only NVENC shows', () => {
    const r = fromDoc({ transcode: { renditions: [{ ...hd, encoder: 'x264', no_fallback: true }] } }).renditions?.[0];
    expect(changeCodec(r as RungRow, 'h265').row).toMatchObject({ encoder: '', noFallback: false });
  });

  it('Fit shows only with both sides', async () => {
    const { u } = await openRung();
    expect(field(1, 'Width (px)')).toHaveAccessibleDescription(
      "Even numbers. Set one side to keep the source's shape; set both to choose how it fits.",
    );
    expect(has('combobox', 'Fit')).toBe(false);
    await u.type(field(1, 'Width (px)'), '1920');
    expect(optionTexts(select(1, 'Fit'))).toEqual(['Pad (default)', 'Crop', 'Stretch', 'Fit inside']);
    await u.clear(field(1, 'Height (px)'));
    expect(has('combobox', 'Fit')).toBe(false);
  });

  it('a fit chosen stays on the page when a side goes, so that Save can point at it', async () => {
    const { u } = await openRung({ width: 1920, resize_mode: 'crop' });
    await u.clear(field(1, 'Width (px)'));
    await u.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByRole('heading', { name: '1 problem to fix before saving' });
    expect(select(1, 'Fit')).toHaveAccessibleDescription('Choose how it fits only when both width and height are set.');
    await u.selectOptions(select(1, 'Fit'), '');
    expect(has('combobox', 'Fit')).toBe(false);
    // The control the focus was on is gone: it goes to the side that is missing.
    expect(field(1, 'Width (px)')).toHaveFocus();
  });

  it('with the width kept and the height gone, the focus goes to Height', async () => {
    const { u } = await openRung({ width: 1920, resize_mode: 'crop' });
    await u.clear(field(1, 'Height (px)'));
    await u.selectOptions(select(1, 'Fit'), '');
    expect(has('combobox', 'Fit')).toBe(false);
    expect(field(1, 'Height (px)')).toHaveFocus();
  });

  it('a stored pad is the default with both sides, and shows as stored once a side goes, so it can be cleared', async () => {
    const { srv, u } = await openRung({ width: 1920, resize_mode: 'pad' });
    expect(select(1, 'Fit')).toHaveValue('');
    expect(optionTexts(select(1, 'Fit'))).toEqual(['Pad (default)', 'Crop', 'Stretch', 'Fit inside']);
    await u.clear(field(1, 'Width (px)'));
    await u.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByRole('heading', { name: '1 problem to fix before saving' });
    expect(select(1, 'Fit')).toHaveAccessibleDescription('Choose how it fits only when both width and height are set.');
    // Not already on the default: a browser fires no change for the option a select is on.
    expect(select(1, 'Fit')).toHaveValue('pad');
    expect(select(1, 'Fit').selectedOptions[0]?.textContent).toBe('pad (as stored)');
    await u.selectOptions(select(1, 'Fit'), '');
    await saveAndConfirm(u);
    await waitFor(() => expect(srv.puts).toHaveLength(1));
    expect(srv.puts[0]?.body.transcode).toEqual({ renditions: [hd] });
  });

  it('a side of 0 is a side left out: Fit shows a stored pad', async () => {
    const { u } = await openRung({ width: 1920, resize_mode: 'pad' });
    await u.clear(field(1, 'Width (px)'));
    await u.type(field(1, 'Width (px)'), '0');
    expect(select(1, 'Fit')).toHaveValue('pad');
  });

  it("a quality preset leaves the width to the source's shape, and a rung with a width is Custom", async () => {
    const { srv, u } = await openRung({ width: 1280, height: 720, bitrate_kbps: 2500, resize_mode: 'crop' });
    expect(select(1, 'Quality preset')).toHaveValue('custom');
    expect(select(1, 'Quality preset')).toHaveAccessibleDescription(
      "Fills the height and the bitrate; the width follows the source's shape.",
    );
    await u.selectOptions(select(1, 'Quality preset'), '1080p');
    expect(select(1, 'Quality preset')).toHaveValue('1080p');
    expect(field(1, 'Width (px)')).toHaveValue('');
    expect(has('combobox', 'Fit')).toBe(false);
    await saveAndConfirm(u);
    await waitFor(() => expect(srv.puts).toHaveLength(1));
    expect(srv.puts[0]?.body.transcode).toEqual({ renditions: [hd] });
  });

  it('Frame rate is a text field with suggestions, and empty is the source', async () => {
    await openRung();
    const f = within(rung(1)).getByRole('combobox', { name: 'Frame rate' }) as HTMLInputElement;
    expect(f.placeholder).toBe('Source');
    expect(f).toHaveAccessibleDescription(
      "Empty keeps the source's rate. A whole number from 1 to 120, N/D such as 30000/1001, or 23.976, 29.97, 59.94.",
    );
    expect([...(f.list?.options ?? [])].map((o) => o.value)).toEqual([
      '23.976',
      '24',
      '25',
      '29.97',
      '30',
      '50',
      '59.94',
      '60',
    ]);
  });

  it("baseline's B-frames say None, not the encoder default, and offer nothing else", async () => {
    const { u } = await openRung();
    expect(optionTexts(select(1, 'B-frames'))[0]).toBe('Encoder default (2)');
    await u.selectOptions(select(1, 'Profile'), 'baseline');
    expect(optionTexts(select(1, 'B-frames'))).toEqual(['None (baseline has no B-frames)']);
  });

  it('baseline keeps a stored -1 as None', async () => {
    const { u } = await openRung({ profile: 'baseline', b_frames: -1 });
    expect(optionTexts(select(1, 'B-frames'))).toEqual(['None (baseline has no B-frames)', 'None']);
    expect(select(1, 'B-frames')).toHaveValue('0');
    // The field stays, and so does the focus.
    await u.selectOptions(select(1, 'B-frames'), '');
    expect(select(1, 'B-frames')).toHaveFocus();
  });

  it('NVENC shows the B-frame hint, and names the encoder it falls back to', async () => {
    const { u } = await openRung({ codec: 'h265' });
    expect(select(1, 'B-frames')).not.toHaveAccessibleDescription();
    await u.selectOptions(select(1, 'Encoder'), 'nvenc');
    expect(select(1, 'B-frames')).toHaveAccessibleDescription(
      'A GPU may encode fewer B-frames than asked: the status shows it as B-frame caps.',
    );
    expect(has('checkbox', 'Fail instead of falling back to x265')).toBe(true);
  });

  it('an AV1 rung with stored B-frames shows them with their error, and one with a level shows Level', async () => {
    const { u } = await openRung({ codec: 'av1', b_frames: 2, level: '5.0' });
    await u.type(screen.getByRole('textbox', { name: 'Language tag' }), 'en');
    await u.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByRole('heading', { name: '2 problems to fix before saving' });
    expect(select(1, 'B-frames')).toHaveAccessibleDescription('AV1 takes no B-frames: clear the field.');
    expect(select(1, 'Level')).toHaveAccessibleDescription('AV1 takes no level.');
    await u.selectOptions(select(1, 'B-frames'), '');
    // Each control goes with its value, and the focus goes to the codec that takes none.
    expect(select(1, 'Codec')).toHaveFocus();
    await u.selectOptions(select(1, 'Level'), '');
    expect(select(1, 'Codec')).toHaveFocus();
    expect(has('combobox', 'B-frames')).toBe(false);
    expect(has('combobox', 'Level')).toBe(false);
  });

  it('values the console does not know stay, as stored', async () => {
    await openRung({ codec: 'vvc' as 'av1', profile: 'high10', level: '9.9' });
    expect(select(1, 'Codec').selectedOptions[0]?.textContent).toBe('vvc (as stored)');
    expect(select(1, 'Profile').selectedOptions[0]?.textContent).toBe('high10 (as stored)');
    expect(select(1, 'Level').selectedOptions[0]?.textContent).toBe('9.9 (as stored)');
  });

  it('rungSummary names the codec, profile, size, fit, rate and encoder', () => {
    const r = (o: Rung) => rungSummary(fromDoc({ transcode: { renditions: [o] } }).renditions?.[0] as RungRow);
    const p720: Rung = { label: '720p', height: 720, bitrate_kbps: 2500 };
    expect(
      r({
        ...p720,
        codec: 'h265',
        profile: 'main10',
        width: 1280,
        resize_mode: 'pad',
        framerate: '29.97',
        encoder: 'nvenc',
        preset: 'p5',
      }),
    ).toBe('720p · H.265 Main 10 · 1280×720 pad · 29.97 fps · 2500 kbit/s · NVENC p5');
    expect(r(p720)).toBe('720p · auto×720 · 2500 kbit/s');
    // Written defaults are defaults.
    expect(r({ ...p720, codec: 'h264', encoder: 'x264', preset: 'veryfast', profile: 'high' })).toBe(
      '720p · auto×720 · 2500 kbit/s',
    );
    expect(r({ label: 'w', width: 640, bitrate_kbps: 900, codec: 'av1', preset: '8' })).toBe(
      'w · AV1 · 640×auto · 900 kbit/s · SVT-AV1 8',
    );
    expect(r({ ...p720, profile: 'main' })).toBe('720p · H.264 Main · auto×720 · 2500 kbit/s');
    expect(r({ label: 'x' })).toBe('x · no size · no bitrate');
    expect(r({ label: 'src', copy: true })).toBe('src · copy of the source');
  });

  it("an older server: a rung offers today's controls only, and height stays required", async () => {
    const s = own({ renditions: [hd] });
    const { srv, u } = await openEditor({ raw: s, resolved: s, old: true });
    const note =
      'This server is older than v2.0.1: codec, size, frame rate and video settings arrive with Open Streamer v2.0.1.';
    expect(await screen.findAllByText(note)).toHaveLength(1);
    expect(within(rung(1)).getByText('hd · 1080p · 4500 kbit/s')).toBeInTheDocument();
    details(1).open = true;
    for (const name of ['Codec', 'Profile', 'Level', 'Fit', 'Frame rate'])
      expect(has('combobox', name), name).toBe(false);
    expect(has('textbox', 'Width (px)')).toBe(false);
    expect(field(1, 'Height (px)')).toHaveAccessibleDescription('Even, from 2 to 4320.');
    expect(select(1, 'Quality preset')).toHaveAccessibleDescription('Fills the height and the bitrate.');
    expect(optionTexts(select(1, 'Encoder'))).toEqual(['Default (x264)', 'x264', 'NVENC']);
    expect(optionTexts(select(1, 'Encoder preset'))).toContain('placebo');
    expect(optionTexts(select(1, 'B-frames'))).toEqual(['Encoder default (2)', 'None', '1', '2', '3']);

    await u.clear(field(1, 'Height (px)'));
    await u.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByRole('heading', { name: '1 problem to fix before saving' });
    expect(field(1, 'Height (px)')).toHaveAccessibleDescription(
      expect.stringContaining('An even whole number from 2 to 4320.'),
    );
    await u.type(field(1, 'Height (px)'), '720');
    await u.selectOptions(select(1, 'Encoder'), 'nvenc');
    await saveAndConfirm(u);
    await waitFor(() => expect(srv.puts).toHaveLength(1));
    expect(srv.puts[0]?.body.transcode).toEqual({
      renditions: [{ label: 'hd', height: 720, bitrate_kbps: 4500, encoder: 'nvenc' }],
    });
    expect(screen.getAllByText(note)).toHaveLength(1);
  });
});
