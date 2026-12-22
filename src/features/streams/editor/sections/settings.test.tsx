import { screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Stream } from '../../../../api/queries';
import { signOut } from '../../../../api/session';
import { findReview, openEditor, saveAndConfirm, status } from '../../../../test/editor';
import { json } from '../../../../test/http';
import { status as streamStatus } from '../../../../test/streams';
import { METADATA_LINE, SEGMENT_LINE } from '../review';

vi.mock('../../../../ui/CodeEditor', () => import('../../../../test/editorMocks').then((m) => m.codeEditor));
vi.mock('../../../../ui/DiffView', () => import('../../../../test/editorMocks').then((m) => m.diffView));

afterEach(() => {
  signOut('user');
  history.replaceState(null, '', location.pathname);
});

const card = (name: string) => screen.getByRole('region', { name });
const box = (name: string | RegExp) => screen.getByRole('textbox', { name }) as HTMLInputElement;
const save = () => screen.getByRole('button', { name: 'Save' });

const HD = { label: '1080p', height: 1080, bitrate_kbps: 4500 };
const SD = { label: '480p', height: 480, bitrate_kbps: 1200 };
const own = (o: Partial<Stream> = {}): Stream => ({ name: 'cam1', inputs: [{ url: 'rtsp://cam.example/1' }], ...o });
const openOwn = (o: Partial<Stream> = {}, more: Parameters<typeof openEditor>[0] = {}) => {
  const s = own(o);
  return openEditor({ raw: s, resolved: s, ...more });
};
const LADDER = { transcode: { renditions: [HD, SD] } };

describe('the settings of server v2.0.1', { timeout: 30_000 }, () => {
  it('the title, the description and the tags save as they are typed, and the review says nothing that runs is touched', async () => {
    const { srv, u } = await openOwn();
    await u.type(box('Title'), 'Cổng trước');
    await u.type(box('Description'), 'Dòng một{enter}Dòng hai');
    await u.type(box('Tags'), 'ngoài trời, HD,');
    expect(box('Title')).toHaveAccessibleDescription(
      "Up to 128 characters, in any script. 10 used. The name stays the stream's identifier.",
    );
    expect(
      within(screen.getByRole('list', { name: 'Tags as they are saved' }))
        .getAllByRole('listitem')
        .map((l) => l.textContent),
    ).toEqual(['ngoài trời', 'HD']);
    expect(status()).toHaveTextContent('Unsaved changes in General');
    srv.putAnswers.push(json(200, { stream: own(), applied: 'metadata' }, { ETag: '"e2"' }));
    const r = await saveAndConfirm(u);
    expect(r).toHaveTextContent('Title: None → Cổng trước');
    expect(r).toHaveTextContent(METADATA_LINE);
    await waitFor(() => expect(srv.puts).toHaveLength(1));
    expect(srv.puts[0]?.body).toEqual(
      own({ title: 'Cổng trước', description: 'Dòng một\nDòng hai', tags: ['ngoài trời', 'HD'] }),
    );
  });

  it('a tag written twice is refused on its field, and a 422 at tags[1] lands there too', async () => {
    const { srv, u } = await openOwn({ tags: ['HD'] });
    await u.type(box('Tags'), ', HD');
    await u.click(save());
    expect(await screen.findByRole('button', { name: /General: Tags/ })).toBeInTheDocument();
    expect(box('Tags')).toHaveAccessibleDescription(expect.stringContaining('HD is written twice.'));
    await u.type(box('Tags'), '2');
    srv.putAnswers.push(
      json(422, { error: { code: 'invalid_config', message: 'x', errors: ['stream "cam1": tags[1]: holds a comma'] } }),
    );
    await saveAndConfirm(u);
    await waitFor(() => expect(box('Tags')).toHaveAttribute('aria-invalid', 'true'));
  });

  it('Live segments: the playlist they make follows the fields and the key frame interval', async () => {
    const { srv, u } = await openOwn({
      transcode: { renditions: [HD], video: { keyframe_interval_sec: 3 } },
      outputs: { hls: true },
    });
    const line = () => card('Live segments').querySelector('[data-live-playlist]')?.textContent;
    expect(line()).toBe('A playlist lists about 18 s: key frames come every 3 s, so a segment lasts 3 s.');
    await u.type(box('Segment length (s)'), '6');
    await u.type(box('Segments listed'), '10');
    expect(line()).toBe('A playlist lists about 60 s.');
    expect(box('Key frame every')).toHaveAccessibleDescription(
      expect.stringContaining('with a segment length of 6 s, each lasts 6 s.'),
    );
    const r = await saveAndConfirm(u);
    expect(r).toHaveTextContent(SEGMENT_LINE);
    await waitFor(() => expect(srv.puts).toHaveLength(1));
    expect(srv.puts[0]?.body.live).toEqual({ segment_sec: 6, window_segments: 10 });
  });

  it('Live segments: more than 300 s together is refused at Save, and the summary leads to the first field', async () => {
    const { u } = await openOwn({ live: { segment_sec: 10, window_segments: 30 } });
    await u.clear(box('Segments listed'));
    await u.type(box('Segments listed'), '60');
    expect(card('Live segments')).toHaveTextContent('The two values together may make at most 300 s.');
    await u.click(save());
    await u.click(await screen.findByRole('button', { name: /Live segments: Live segments: Segments of 10 s, 60/ }));
    expect(box('Segment length (s)')).toHaveFocus();
  });

  it("the template's live segments are shown as inherited; an edit of one key writes both", async () => {
    const raw = own({ template: 'cams' });
    const { srv, u } = await openEditor({
      raw,
      resolved: { ...raw, live: { segment_sec: 4, window_segments: 12 } },
    });
    expect(card('Live segments')).toHaveTextContent('inherited from cams');
    expect(box('Segments listed')).toHaveValue('12');
    await u.clear(box('Segments listed'));
    await u.type(box('Segments listed'), '20');
    const r = await saveAndConfirm(u);
    expect(r).toHaveTextContent('This stream will stop inheriting live from template cams.');
    await waitFor(() => expect(srv.puts).toHaveLength(1));
    expect(srv.puts[0]?.body.live).toEqual({ segment_sec: 4, window_segments: 20 });
  });

  it('DVR: the renditions are chosen from the ladder, and go with the recording', async () => {
    const { srv, u } = await openOwn(LADDER);
    const group = () => within(card('Recording (DVR)')).queryByRole('radiogroup', { name: 'Renditions recorded' });
    expect(group()).toBeNull();
    await u.type(box('Keep for (hours)'), '24');
    expect(within(group() as HTMLElement).getByRole('radio', { name: 'All' })).toBeChecked();
    await u.click(screen.getByRole('radio', { name: 'The first' }));
    expect(card('Recording (DVR)')).toHaveTextContent('1080p is recorded, the one the outputs with one quality send.');
    await u.click(screen.getByRole('radio', { name: 'Choose' }));
    const pick = (name: string) => screen.getByRole('checkbox', { name });
    expect(pick('1080p')).toBeChecked();
    expect(pick('480p')).toBeChecked();
    await u.click(pick('1080p'));
    await u.click(pick('480p'));
    await u.click(save());
    await waitFor(() => expect(group()).toHaveAttribute('aria-invalid', 'true'));
    expect(card('Recording (DVR)')).toHaveTextContent('Choose at least one rendition, or all of them.');
    await u.click(pick('480p'));
    await u.click(pick('1080p'));
    await u.click(pick('1080p'));
    await saveAndConfirm(u);
    await waitFor(() => expect(srv.puts).toHaveLength(1));
    expect(srv.puts[0]?.body.dvr).toEqual({ retention_hours: 24, renditions: ['480p'] });
  });

  it('DVR: a label that left the ladder stays in the list, refused at Save, and can be taken out', async () => {
    const { srv, u } = await openOwn({
      transcode: { renditions: [HD, SD] },
      dvr: { retention_hours: 24, renditions: ['480p', '1080p'] },
    });
    await u.click(screen.getByRole('button', { name: 'Remove rendition 2' }));
    await u.click(save());
    await waitFor(() => expect(card('Recording (DVR)')).toHaveTextContent('480p is not a rendition of this stream'));
    await u.click(screen.getByRole('checkbox', { name: '480p (not in the ladder)' }));
    await saveAndConfirm(u);
    await waitFor(() => expect(srv.puts).toHaveLength(1));
    expect(srv.puts[0]?.body.dvr?.renditions).toEqual(['1080p']);
  });

  it('DVR: the choice stays while the hours are typed again', async () => {
    const { u } = await openOwn(LADDER);
    await u.type(box('Keep for (hours)'), '24');
    await u.click(screen.getByRole('radio', { name: 'The first' }));
    await u.clear(box('Keep for (hours)'));
    await u.type(box('Keep for (hours)'), '48');
    expect(screen.getByRole('radio', { name: 'The first' })).toBeChecked();
  });

  it('DVR: turning the recording off drops the renditions', async () => {
    const { srv, u } = await openOwn({ ...LADDER, dvr: { retention_hours: 24, renditions: 'first' } });
    await u.clear(box('Keep for (hours)'));
    expect(screen.queryByRole('radiogroup', { name: 'Renditions recorded' })).toBeNull();
    await saveAndConfirm(u);
    await waitFor(() => expect(srv.puts).toHaveLength(1));
    expect(srv.puts[0]?.body).not.toHaveProperty('dvr');
  });

  it('the gain: a decimal, with the word that a copy takes none; it hides with a copy unless it holds a value', async () => {
    const { srv, u } = await openOwn(LADDER);
    expect(box('Gain (dB)')).toHaveAccessibleDescription(
      expect.stringContaining('It does nothing beside a copy of the audio.'),
    );
    await u.type(box('Gain (dB)'), '-2.55');
    await u.click(save());
    await waitFor(() => expect(box('Gain (dB)')).toHaveAttribute('aria-invalid', 'true'));
    await u.type(box('Gain (dB)'), '{backspace}');
    const r = await saveAndConfirm(u);
    expect(r).toHaveTextContent('The audio moves to the new level with no break.');
    await waitFor(() => expect(srv.puts).toHaveLength(1));
    expect(srv.puts[0]?.body.transcode?.audio).toEqual({ gain_db: -2.5 });
  });

  it('a gain stored beside a copy shows, so that it can be cleared', async () => {
    await openOwn({ transcode: { renditions: [HD], audio: { copy: true, gain_db: 3 } } });
    expect(box('Gain (dB)')).toHaveValue('3');
  });

  it('B-frames: None writes 0, a stored 0 is None and stays, and the default is a key left out', async () => {
    const { srv, u } = await openOwn({ transcode: { renditions: [{ ...HD, b_frames: 0 }, SD] } });
    for (const d of document.querySelectorAll('details')) d.open = true;
    const [first, second] = screen.getAllByRole('combobox', { name: 'B-frames' }) as [
      HTMLSelectElement,
      HTMLSelectElement,
    ];
    expect(first.selectedOptions[0]).toHaveTextContent(/^None$/);
    expect(second.selectedOptions[0]).toHaveTextContent('Encoder default (2)');
    await u.selectOptions(second, 'None');
    await saveAndConfirm(u);
    await waitFor(() => expect(srv.puts).toHaveLength(1));
    expect(srv.puts[0]?.body.transcode?.renditions?.map((r) => r.b_frames)).toEqual([0, 0]);
  });

  it('the margins: decimals and 0, and none at the centre', async () => {
    const { srv, u } = await openOwn({ transcode: { renditions: [HD], watermark: { text: 'Cam' } } });
    const x = 'Margin from the side (%)';
    const y = 'Margin from the top or bottom (%)';
    await u.type(box(x), '0');
    await u.type(box(y), '2.5');
    await saveAndConfirm(u);
    await waitFor(() => expect(srv.puts).toHaveLength(1));
    expect(srv.puts[0]?.body.transcode?.watermark).toEqual({ text: 'Cam', margin_x_pct: 0, margin_y_pct: 2.5 });
    await u.click(await screen.findByRole('radio', { name: 'Centre' }));
    expect(screen.queryByRole('textbox', { name: x })).toBeNull();
    expect(card('Watermark')).toHaveTextContent('The centre takes no margin.');
  });

  it('a push is switched off with its URL and its key kept, and takes a name', async () => {
    const url = 'rtmp://a.example/live/abxxxxx';
    const { srv, u } = await openOwn(
      { outputs: { push: [{ url }] } },
      {
        status: streamStatus('cam1', {
          pushes: [{ id: 'p', target: url, state: 'disabled', connects: 0, failures: 0 }],
        }),
      },
    );
    expect(await screen.findByText('Now: switched off')).toBeInTheDocument();
    await u.type(box('Push 1 name'), 'Kênh chính');
    await u.click(screen.getByRole('checkbox', { name: 'Push 1 is on' }));
    expect(box('Push 1 URL')).toHaveValue(url);
    const r = await saveAndConfirm(u);
    expect(r).toHaveTextContent('Push 1 (Kênh chính): switched off');
    await waitFor(() => expect(srv.puts).toHaveLength(1));
    expect(srv.puts[0]?.body.outputs?.push).toEqual([{ url, name: 'Kênh chính', disabled: true }]);
  });

  it("two pushes that show alike are told to take names; the server's refusal lands on the URL it names", async () => {
    const url = 'rtmp://a.example/live/abxxxxx';
    const push = [{ url }, { url }];
    const { srv, u } = await openOwn({ outputs: { hls: true, push } });
    const note = /^Push 1 and Push 2 show the same URL, since only the start of a key is shown\. Give each a name/;
    expect(within(card('Push destinations')).getByText(note)).toBeInTheDocument();
    await u.type(box('Push 1 name'), 'a');
    await u.click(screen.getByRole('checkbox', { name: 'Push 2 is on' }));
    srv.putAnswers.push(
      json(422, {
        error: {
          code: 'invalid_config',
          message: 'the config is invalid',
          errors: [
            'stream "cam1": outputs.push[1].url: holds the redaction mask and the stored stream has no one secret it stands for; send the real value',
          ],
        },
      }),
    );
    await u.click(save());
    const r = await findReview();
    expect(r).toHaveTextContent('Without names the server gives their stored keys back in order');
    await u.click(within(r).getByRole('button', { name: 'Confirm save' }));
    await waitFor(() => expect(box('Push 2 URL')).toHaveAttribute('aria-invalid', 'true'));
    expect(box('Push 1 URL')).not.toHaveAttribute('aria-invalid');
    await u.type(box('Push 2 name'), 'b');
    expect(within(card('Push destinations')).queryByText(note)).toBeNull();
  });

  it('two pairs of pushes that show alike get a note each', async () => {
    const [a, b] = ['rtmp://a.example/live/abxxxxx', 'rtmp://b.example/live/cdxxxxx'];
    await openOwn({ outputs: { hls: true, push: [{ url: a }, { url: b }, { url: a }, { url: b }] } });
    const push = within(card('Push destinations'));
    expect(push.getByText(/^Push 1 and Push 3 show the same URL/)).toBeInTheDocument();
    expect(push.getByText(/^Push 2 and Push 4 show the same URL/)).toBeInTheDocument();
    expect(push.getAllByText(/show the same URL, since/)).toHaveLength(2);
  });

  it('a comma or a plus sign in a decimal field: the message says how to write it', async () => {
    const { u } = await openOwn({ transcode: { renditions: [HD, SD], watermark: { text: 'x' } } });
    await u.type(box('Gain (dB)'), '+3');
    await u.type(box('Margin from the side (%)'), '2,5');
    await u.click(save());
    expect(box('Gain (dB)')).toHaveAccessibleDescription(/with a decimal point and no \+ sign, such as -2\.5\./);
    expect(box('Margin from the side (%)')).toHaveAccessibleDescription(
      /with a decimal point, such as 2\.5, or empty\./,
    );
  });

  it('an older server gets none of these controls, and none of their keys', async () => {
    const { srv, u } = await openOwn(
      {
        outputs: { hls: true, push: [{ url: 'rtmp://a.example/live/abxxxxx' }] },
        transcode: { renditions: [HD, SD], watermark: { text: 'x' } },
        dvr: { retention_hours: 1 },
      },
      { old: true },
    );
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Live segments' })).toBeNull());
    expect(screen.queryByRole('button', { name: 'Live segments' })).toBeNull();
    for (const name of ['Title', 'Description', 'Tags', 'Push 1 name', 'Gain (dB)', /^Margin/])
      expect(screen.queryByRole('textbox', { name }), String(name)).toBeNull();
    expect(screen.queryByRole('checkbox', { name: 'Push 1 is on' })).toBeNull();
    expect(screen.queryByRole('radiogroup', { name: 'Renditions recorded' })).toBeNull();
    // None is -1 there: a server of v2.0.0 reads 0 as its default.
    for (const d of document.querySelectorAll('details')) d.open = true;
    await u.selectOptions(screen.getAllByRole('combobox', { name: 'B-frames' })[0] as HTMLElement, 'None');
    await saveAndConfirm(u);
    await waitFor(() => expect(srv.puts).toHaveLength(1));
    expect(srv.puts[0]?.body).toEqual(
      own({
        outputs: { hls: true, push: [{ url: 'rtmp://a.example/live/abxxxxx' }] },
        transcode: { renditions: [{ ...HD, b_frames: -1 }, SD], watermark: { text: 'x' } },
        dvr: { retention_hours: 1 },
      }),
    );
  });
});
