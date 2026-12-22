import { describe, expect, it } from 'vitest';
import type { Stream } from '../../../api/queries';
import { fromDoc, parseTags, prepare, sameDraft, toDec, toDoc } from './draft';
import type { CheckContext } from './effective';
import { editorFields, formGaps, labelOf, placeServerErrors } from './fields';
import {
  changeLines,
  DEFAULTS_LINE,
  effectsOf,
  GAIN_COPY_LINE,
  GAIN_LINE,
  knownUrls,
  METADATA_LINE,
  PUSH_KEPT_LINE,
  REBUILD_LINE,
  RECORD_LINE,
  reviewDoc,
  SEGMENT_LINE,
  WINDOW_LINE,
} from './review';
import { lookAlikes, pushNameCheck, TEXT, validate, warnings } from './validate';

/**
 * The settings server v2.0.1 gained last, through the editor's pure parts:
 * the draft and its document, the checks at Save, and the review.
 */

const INPUTS = [{ url: 'srt://a:1' }];
const HD = { label: '1080p', height: 1080, bitrate_kbps: 4500 };
const SD = { label: '480p', height: 480, bitrate_kbps: 1200 };
const one: Stream = { name: 'a', inputs: INPUTS };
const ladder: Stream = { ...one, transcode: { renditions: [HD, SD] } };

const ctx = (base: Stream, resolved: Stream = base): CheckContext => ({ isNew: false, base, resolved, v201: true });
const errs = (o: Partial<Stream>, base = one) => validate({ ...base, ...o }, ctx(base));
const effects = (before: Stream, after: Stream) => effectsOf(before, after, ctx(before));
const lines = (before: Stream, after: Stream) =>
  changeLines(before, after, knownUrls(before), before).flatMap((s) => s.lines);
/** doc through a draft and back. */
const round = (doc: Stream, base = doc) => toDoc(fromDoc(doc), base);

describe('the draft holds every new setting and writes it back', () => {
  const FULL: Stream = {
    name: 'a',
    title: 'Cổng trước',
    description: 'Dòng một\nDòng hai',
    tags: ['ngoài trời', 'HD'],
    inputs: INPUTS,
    outputs: {
      hls: true,
      push: [{ url: 'rtmp://h/live/abxxxxx', name: 'main', disabled: true }, { url: 'rtmp://h/b' }],
    },
    transcode: {
      renditions: [
        { ...HD, b_frames: 0 },
        { ...SD, b_frames: -1 },
      ],
      audio: { bitrate_kbps: 96, gain_db: -2.5 },
      watermark: { text: 'Cam', margin_x_pct: 0, margin_y_pct: 2.5 },
    },
    dvr: { retention_hours: 24, renditions: ['480p'] },
    live: { segment_sec: 4, window_segments: 12 },
  };

  it('a document comes back as it was, 0 B-frames and a margin of 0 included', () => {
    expect(round(FULL)).toEqual(FULL);
    expect(validate(FULL, ctx(FULL))).toEqual({});
  });

  it('0 B-frames and an absent key are two values: in the draft, the document and the comparison', () => {
    const none = fromDoc({ ...one, transcode: { renditions: [{ ...HD, b_frames: 0 }] } });
    const absent = fromDoc({ ...one, transcode: { renditions: [HD] } });
    expect(none.renditions?.[0]?.bframes).toBe('0');
    expect(absent.renditions?.[0]?.bframes).toBe('');
    expect(sameDraft(none, absent, one)).toBe(false);
    expect(toDoc(absent, one).transcode?.renditions?.[0]).not.toHaveProperty('b_frames');
  });

  it('turning recording off drops the renditions, and keeps the choice while it is off', () => {
    const base: Stream = { ...ladder, dvr: { retention_hours: 24, renditions: 'first' } };
    const d = fromDoc(base);
    for (const retention of ['', '0'])
      expect(toDoc({ ...d, dvr: { retention, max_size: '', record: 'first' } }, base).dvr ?? {}).not.toHaveProperty(
        'renditions',
      );
    expect(toDoc({ ...d, dvr: { retention: '48', max_size: '', record: 'first' } }, base).dvr).toEqual({
      retention_hours: 48,
      renditions: 'first',
    });
    // The choice is held while the hours are typed again, though nothing of it would be sent.
    const off = { ...fromDoc(one), dvr: { retention: '', max_size: '', record: 'first' as const } };
    expect(sameDraft(off, fromDoc(one), one)).toBe(false);
    expect(toDoc(off, one)).toEqual(one);
  });

  it('parseTags: parts between commas, trimmed, empties left out; a stored tag is kept as it is stored', () => {
    expect(parseTags('a, b ,,c,', undefined)).toEqual(['a', 'b', 'c']);
    expect(parseTags('', ['a'])).toEqual([]);
    expect(parseTags(' HD, 4K', [' HD'])).toEqual([' HD', '4K']);
    expect(parseTags('Hà Nội，日本', undefined)).toEqual(['Hà Nội，日本']);
    const base: Stream = { ...one, tags: [' HD', 'x'] };
    expect(round(base)).toEqual(base);
    // A comma typed after a tag is not lost, though the tags are the same.
    const hd: Stream = { ...one, tags: ['HD'] };
    expect(sameDraft({ ...fromDoc(hd), tags: 'HD,' }, fromDoc(hd), hd)).toBe(false);
    expect(toDoc({ ...fromDoc(hd), tags: 'HD,' }, hd)).toEqual(hd);
  });

  it('toDec reads decimals of both signs, and keeps what is no number for Save to refuse', () => {
    expect([toDec(''), toDec('-2.5'), toDec('0'), toDec('.5'), toDec('3.')]).toEqual([undefined, -2.5, 0, 0.5, 3]);
    expect(Object.is(toDec('-0'), 0)).toBe(true);
    expect([toDec('+3'), toDec('2,5'), toDec('x')]).toEqual(['+3', '2,5', 'x']);
  });

  it('prepare refuses a text that is no number, on its field', () => {
    const d = fromDoc({ ...ladder, transcode: { ...ladder.transcode, audio: {}, watermark: { text: 'x' } } });
    const bad = prepare(
      {
        ...d,
        audio: { copy: false, bitrate: '', channels: '', sample_rate: '', gain: '3dB' },
        ...(d.watermark === undefined ? {} : { watermark: { ...d.watermark, marginX: 'x', marginY: '1,5' } }),
        live: { segment: '2.5', window: 'x' },
      },
      ctx(ladder),
    );
    expect(bad.errors).toEqual({
      'transcode.audio.gain_db': TEXT.gain,
      'transcode.watermark.margin_x_pct': TEXT.margin,
      'transcode.watermark.margin_y_pct': TEXT.margin,
      'live.segment_sec': TEXT.segment,
      'live.window_segments': TEXT.window,
    });
  });
});

describe('the checks at Save', () => {
  it('counts characters as the server does, in code points: 128 emoji are a title', () => {
    expect(errs({ title: '🎥'.repeat(128) })).toEqual({});
    expect(errs({ title: 'ế'.repeat(129) })).toEqual({ title: 'At most 128 characters: this has 129.' });
    expect(errs({ title: 'a\tb' })).toEqual({ title: TEXT.control });
    expect(errs({ description: 'a\r\nb' })).toEqual({});
    expect(errs({ description: 'a\tb' })).toEqual({ description: TEXT.controlLines });
    expect(errs({ description: 'x'.repeat(1025) })).toEqual({
      description: 'At most 1024 characters: this has 1025.',
    });
  });

  it('tags: at most 16, each of at most 32 characters, none twice', () => {
    expect(errs({ tags: ['HD', 'hd'] })).toEqual({});
    expect(errs({ tags: ['HD', 'x', 'HD'] })).toEqual({ tags: 'HD is written twice.' });
    expect(errs({ tags: ['đ'.repeat(32)] })).toEqual({});
    expect(errs({ tags: ['a'.repeat(33)] })).toEqual({
      tags: `A tag has at most 32 characters: ${'a'.repeat(33)} has 33.`,
    });
    expect(errs({ tags: Array.from({ length: 17 }, (_, i) => `t${i}`) })).toEqual({ tags: TEXT.tagsMany });
  });

  it('live: each key in its range, 0 the default, and the two together at most 300 s, defaults counted', () => {
    for (const live of [{}, { segment_sec: 0, window_segments: 0 }, { segment_sec: 5, window_segments: 60 }])
      expect(errs({ live })).toEqual({});
    expect(errs({ live: { segment_sec: 11 } })).toEqual({ 'live.segment_sec': TEXT.segment });
    expect(errs({ live: { window_segments: 2 } })).toEqual({ 'live.window_segments': TEXT.window });
    expect(errs({ live: { segment_sec: 6, window_segments: 60 } })).toEqual({
      live: 'Segments of 6 s, 60 of them, are 360 s: at most 300 s, since they are kept in memory. To go back further, record the stream.',
    });
    expect(Object.keys(errs({ live: { segment_sec: 10, window_segments: 31 } }))).toEqual(['live']);
  });

  it('dvr.renditions: labels of the ladder that applies, own or inherited; refused without a retention', () => {
    const dvr = (renditions: NonNullable<Stream['dvr']>['renditions']) =>
      errs({ dvr: { retention_hours: 1, ...(renditions === undefined ? {} : { renditions }) } }, ladder);
    for (const ok of ['all', 'first', ['480p'], ['1080p', '480p']] as const)
      expect(dvr(typeof ok === 'string' ? ok : [...ok])).toEqual({});
    const key = 'dvr.renditions';
    expect(dvr([])).toEqual({ [key]: TEXT.record });
    expect(dvr(['720p'])).toEqual({ [key]: '720p is not a rendition of this stream: leave it out.' });
    expect(dvr(['480p', '480p'])).toEqual({ [key]: '480p is written twice.' });
    expect(errs({ dvr: { renditions: 'first' } }, ladder)).toEqual({ [key]: TEXT.recordNeeds });
    // Without a ladder the labels do nothing, and the server takes them.
    expect(errs({ dvr: { retention_hours: 1, renditions: ['x'] } })).toEqual({});
    // The template's dvr beside a ladder of the stream's own.
    const raw: Stream = { ...one, template: 't' };
    const resolved: Stream = { ...ladder, template: 't', dvr: { retention_hours: 1, renditions: ['480p'] } };
    expect(validate({ ...raw, transcode: { renditions: [HD] } }, ctx(raw, resolved))).toEqual({
      [key]: '480p is not a rendition of this stream: leave it out.',
    });
  });

  it('gain: -30 to 30 in tenths', () => {
    const gain = (gain_db: number) => errs({ transcode: { ...ladder.transcode, audio: { gain_db } } }, ladder);
    for (const g of [-30, -2.5, 0, 0.1, 0.3, 29.9, 30]) expect(gain(g), String(g)).toEqual({});
    for (const g of [-30.1, 31, 0.25]) expect(gain(g), String(g)).toEqual({ 'transcode.audio.gain_db': TEXT.gain });
  });

  it('margins: 0 to 100, decimals; none at the centre, a 0 included; a margin alone draws nothing', () => {
    const wm = (watermark: object) => errs({ transcode: { ...ladder.transcode, watermark } }, ladder);
    const W = 'transcode.watermark';
    expect(wm({ text: 'x', margin_x_pct: 0, margin_y_pct: 99.5 })).toEqual({});
    expect(wm({ text: 'x', margin_x_pct: -1, margin_y_pct: 101 })).toEqual({
      [`${W}.margin_x_pct`]: TEXT.margin,
      [`${W}.margin_y_pct`]: TEXT.margin,
    });
    expect(wm({ text: 'x', position: 'c', margin_x_pct: 0 })).toEqual({ [`${W}.margin_x_pct`]: TEXT.marginCentre });
    expect(wm({ margin_x_pct: 0 })).toEqual({ [W]: TEXT.wmNeither });
  });

  it("a push's name: 64 characters, not blank, no URL, not the mask", () => {
    expect(pushNameCheck('Kênh chính')).toBeUndefined();
    expect(pushNameCheck('x'.repeat(65))).toBe('At most 64 characters: this has 65.');
    expect(pushNameCheck('  ')).toBe(TEXT.pushNameBlank);
    expect(pushNameCheck('rtmp://h/a')).toBe(TEXT.pushNameUrl);
    expect(pushNameCheck('xxxxx')).toBe(TEXT.pushNameMask);
    expect(pushNameCheck('a\tb')).toBe(TEXT.control);
    expect(errs({ outputs: { push: [{ url: 'rtmp://h/a', name: ' ' }] } })).toEqual({
      'outputs.push.0.name': TEXT.pushNameBlank,
    });
  });

  it("a 422 lands on the new fields, and each has the words of the error summary's line", () => {
    const doc: Stream = {
      ...ladder,
      outputs: { push: [{ url: 'rtmp://h/a' }, { url: 'rtmp://h/b' }] },
      dvr: { retention_hours: 1, renditions: ['x'] },
    };
    const mask = 'holds the redaction mask and the stored stream has no one secret it stands for; send the real value';
    const { placed, unplaced } = placeServerErrors(
      [
        'stream "a": title: 129 characters, want at most 128',
        'stream "a": tags[1]: repeats tags[0]',
        'stream "a": live: segment_sec 10 times window_segments 60 is 600 s, want at most 300',
        'stream "a": dvr.renditions[0]: "x" is not a label of transcode.renditions',
        `stream "a": outputs.push[1].url: ${mask}`,
        'stream "a": outputs.push[0].name: is blank; leave it out for none',
      ],
      doc,
    );
    expect(unplaced).toEqual([]);
    expect(Object.keys(placed).sort()).toEqual([
      'dvr.renditions',
      'live',
      'outputs.push.0.name',
      'outputs.push.1.url',
      'tags',
      'title',
    ]);
    const d = fromDoc(doc);
    expect(['title', 'live', 'dvr.renditions', 'outputs.push.0.name'].map((k) => labelOf(k, d))).toEqual([
      'Title',
      'Live segments',
      'Renditions recorded',
      'Push 1: Name',
    ]);
    expect(editorFields(doc)).toContain('outputs.push.1.disabled');
  });

  it('formGaps knows the new fields, their types, and what an older server lacks', () => {
    const doc = {
      name: 'a',
      title: 'x',
      description: 'y',
      tags: ['z'],
      live: { segment_sec: 2 },
      outputs: { push: [{ url: 'u', name: 'n', disabled: true }] },
      dvr: { retention_hours: 1, renditions: ['a'] },
      transcode: { audio: { gain_db: 0.5 }, watermark: { text: 'x', margin_x_pct: 1.5 } },
    };
    expect(formGaps(doc)).toEqual({ unknown: [], types: {} });
    expect(formGaps(doc, false).unknown.sort()).toEqual([
      'description',
      'dvr.renditions',
      'live',
      'outputs.push.0.disabled',
      'outputs.push.0.name',
      'tags',
      'title',
      'transcode.audio.gain_db',
      'transcode.watermark.margin_x_pct',
    ]);
    expect(formGaps({ tags: 'x', dvr: { renditions: 'some' }, transcode: { audio: { gain_db: '1' } } }).types).toEqual({
      tags: 'Expected a list.',
      'dvr.renditions': 'Expected all, first or a list of labels.',
      'transcode.audio.gain_db': 'Expected a number.',
    });
  });
});

describe('push targets whose URLs show alike', () => {
  const u = 'rtmp://h/live/abxxxxx';
  type Push = { url: string; name?: string; disabled?: boolean };
  const warn = (stored: Push[], sent: Push[]) => {
    const base: Stream = { ...one, outputs: { push: stored } };
    return warnings({ ...one, outputs: { push: sent } }, ctx(base));
  };
  const A = { url: u, name: 'a' };
  const B = { url: u, name: 'b' };

  it('lookAlikes: the ones a name does not tell apart, one group per URL', () => {
    const v = 'rtmp://h/live/cdxxxxx';
    expect(lookAlikes([{ url: u }, { url: v }, { url: u }])).toEqual([[0, 2]]);
    expect(lookAlikes([{ url: u }, { url: v }, { url: u }, { url: v }])).toEqual([
      [0, 2],
      [1, 3],
    ]);
    // One without a name is told apart by the other's.
    expect(lookAlikes([A, { url: u }])).toEqual([]);
    expect(lookAlikes([A, { url: u }, { url: v }, { url: v }])).toEqual([[2, 3]]);
    expect(lookAlikes([A, A])).toEqual([[0, 1]]);
    expect(lookAlikes([A, B])).toEqual([]);
    expect(lookAlikes([{ url: 'rtmp://h/open' }, { url: 'rtmp://h/open' }])).toEqual([]);
  });

  it('named ones may move, go and be switched without a warning', () => {
    expect(warn([A, B], [B, A])).toEqual({});
    expect(warn([A, B], [B])).toEqual({});
    expect(warn([A, B], [A, { ...B, disabled: true }])).toEqual({});
    // The one without a name is not known by the other's going: the server refuses it.
    expect(Object.keys(warn([A, { url: u }], [{ url: u }]))).toEqual(['outputs.push.0.url']);
  });

  it('two without names are told to take one each', () => {
    const w = warn([{ url: u }, { url: u }], [{ url: u }, { url: u }]);
    expect(Object.keys(w)).toEqual(['outputs.push.0.url', 'outputs.push.1.url']);
    expect(w['outputs.push.0.url']).toBe(
      'Push 2 shows the same URL. Without names the server gives their stored keys back in order, so one moved past the other takes its key. Give each a name and save, before you move, remove or switch one.',
    );
  });

  it('one switched on and another off is refused by the server when nothing tells which: the warning says so', () => {
    const off = { url: u, disabled: true };
    const want = expect.stringContaining('save one of the two changes first');
    expect(warn([{ url: u }, off], [off, { url: u }])).toEqual({
      'outputs.push.0.url': want,
      'outputs.push.1.url': want,
    });
    // Named, and each in its place: the server takes it.
    expect(warn([A, { ...B, disabled: true }], [{ ...A, disabled: true }, B])).toEqual({});
    // Named, and moved as well: the names may have moved and not the entries.
    expect(Object.keys(warn([A, { ...B, disabled: true }], [B, { ...A, disabled: true }]))).toHaveLength(2);
  });

  it('two rows of one stored key: one of them needs its own', () => {
    expect(warn([{ url: u }], [{ url: u }, { url: u }])).toEqual({
      'outputs.push.0.url':
        "Push 2 shows the same URL, and the server holds one key for it: type this one's key again.",
      'outputs.push.1.url':
        "Push 1 shows the same URL, and the server holds one key for it: type this one's key again.",
    });
  });
});

describe('the review', () => {
  it('the texts for people: what changes, in words, and that nothing that runs is touched', () => {
    const after: Stream = { ...one, title: 'Cổng trước', description: 'a\nb', tags: ['HD'] };
    expect(lines(one, after)).toEqual(['Title: None → Cổng trước', 'Description: written', 'Tags: None → HD']);
    expect(effects(one, after)).toEqual([METADATA_LINE]);
    expect(lines(after, { ...after, description: 'c', tags: ['HD', '4K'] })).toEqual([
      'Description: changed',
      'Tags: HD → HD, 4K',
    ]);
    expect(lines(after, one)).toEqual(['Title: Cổng trước → None', 'Description: removed', 'Tags: HD → None']);
    // On a disabled stream too: the server answers metadata, not stopped.
    const off = { ...one, disabled: true };
    expect(effects(off, { ...off, title: 'x' })).toEqual([METADATA_LINE]);
    expect(effects(off, { ...off, title: 'x', audio_language: 'vi' })[0]).toMatch(/^It stays disabled/);
    // Beside an edit of what runs, that edit says what happens.
    expect(effects(ladder, { ...ladder, title: 'x', layout: ['video'] })[0]).toMatch(/^The stream is rebuilt/);
    expect(changeLines({}, after, new Set()).flatMap((s) => s.lines)).toEqual(
      expect.arrayContaining(['Title: Cổng trước', 'Description: written', 'Tags: HD']),
    );
  });

  it('a URL typed in a text shows no secret, in the lines and in the document', () => {
    const after: Stream = {
      ...one,
      title: 'rtsp://u:secret1@h/x',
      description: 'see http://h/?token=secret2',
      tags: ['http://h/?token=secret3'],
    };
    const text = JSON.stringify([lines(one, after), reviewDoc(after, knownUrls(one))]);
    expect(text).not.toMatch(/secret\d/);
    const again = { ...after, title: 'rtsp://u:other@h/x' };
    expect(lines(after, again)).toEqual(['Title: rtsp://xxxxx@h/x (replaced)']);
  });

  it('live segments apply to the running stream; writing the defaults changes nothing', () => {
    const live = (l: Stream['live']) => ({ ...ladder, live: l }) as Stream;
    expect(effects(ladder, live({ segment_sec: 4 }))).toEqual([
      'Applied to the running stream: its viewers keep playing.',
      SEGMENT_LINE,
    ]);
    expect(effects(ladder, live({ window_segments: 12 }))[1]).toBe(WINDOW_LINE);
    expect(effects(ladder, live({ segment_sec: 2, window_segments: 6 }))).toEqual(['Nothing changes in how it runs.']);
    expect(lines(ladder, live({ segment_sec: 4 }))).toEqual(['Segment length (s): 2 s (default) → 4 s']);
  });

  it('the renditions recorded: live, a recording that goes on; all written out changes nothing', () => {
    const dvr = (d: Stream['dvr']) => ({ ...ladder, dvr: d }) as Stream;
    const all = dvr({ retention_hours: 24 });
    const first = dvr({ retention_hours: 24, renditions: 'first' });
    expect(effects(all, first)).toEqual(['Applied to the running stream: its viewers keep playing.', RECORD_LINE]);
    expect(lines(all, first)).toEqual(['Renditions recorded: All (default) → The first of the ladder']);
    expect(effects(all, dvr({ retention_hours: 24, renditions: 'all' }))).toEqual(['Nothing changes in how it runs.']);
    expect(effects(ladder, first)[1]).toBe('Recording starts.');
  });

  it('the gain alone is live; beside another setting of the audio the transcoder restarts', () => {
    const audio = (a: object) => ({ ...ladder, transcode: { ...ladder.transcode, audio: a } }) as Stream;
    expect(effects(ladder, audio({ gain_db: 3 }))).toEqual([
      'Applied to the running stream: its viewers keep playing.',
      GAIN_LINE,
    ]);
    expect(effects(audio({ copy: true }), audio({ copy: true, gain_db: 3 }))[1]).toBe(GAIN_COPY_LINE);
    expect(effects(ladder, audio({ gain_db: 3, bitrate_kbps: 96 }))).toEqual([REBUILD_LINE]);
    expect(lines(audio({ gain_db: 3 }), audio({ gain_db: -1.5 }))).toEqual(['Gain (dB): +3 dB → -1.5 dB']);
  });

  it('0 B-frames is a change of the encode; a written 2 is the default, and -1 is 0 by its other name', () => {
    const b = (b_frames?: number) =>
      ({
        ...one,
        transcode: { renditions: [{ ...HD, ...(b_frames === undefined ? {} : { b_frames }) }] },
      }) as Stream;
    expect(effects(b(), b(0))).toEqual([REBUILD_LINE]);
    expect(lines(b(), b(0))).toEqual(['Rendition 1: B-frames: Encoder default (2) → None']);
    expect(effects(b(), b(2))).toEqual([DEFAULTS_LINE]);
    expect(effects(b(-1), b(0))).toEqual([DEFAULTS_LINE]);
  });

  it("a watermark's margins are named, 0 included, and a new position alone names none", () => {
    const wm = (o: object) =>
      ({ ...ladder, transcode: { ...ladder.transcode, watermark: { text: 'x', ...o } } }) as Stream;
    expect(lines(wm({}), wm({ margin_x_pct: 0 }))).toEqual([
      'Margin from the side (%): 2 % of the height (default) → 0 % of the width',
    ]);
    expect(lines(wm({}), wm({ position: 'c' }))).toEqual(['Position: Top left → Centre']);
    expect(effects(wm({}), wm({ margin_y_pct: 4 }))[0]).toMatch(/^Applied to the running stream/);
  });

  it('a push switched or named: the line names it, and only a switch starts or stops one', () => {
    const u = 'rtmp://h/live/abxxxxx';
    const push = (...p: { url: string; name?: string; disabled?: boolean }[]) =>
      ({ ...one, outputs: { hls: true, push: p } }) as Stream;
    const before = push({ url: u }, { url: 'rtmp://h/b' });
    const off = push({ url: u, disabled: true }, { url: 'rtmp://h/b' });
    expect(lines(before, off)).toEqual(['Push 1: switched off']);
    expect(effects(before, off)).toEqual(['Applied in place: the stream keeps running.', 'Pushes start or stop.']);
    const named = push({ url: u, name: 'Kênh chính' }, { url: 'rtmp://h/b' });
    expect(lines(before, named)).toEqual(['Push 1: Name: None → Kênh chính']);
    expect(effects(before, named)[1]).toBe(PUSH_KEPT_LINE);
    // Moved and switched at once: still the same target.
    expect(lines(named, push({ url: 'rtmp://h/b' }, { url: u, name: 'Kênh chính', disabled: true }))).toEqual([
      'Push 2 moved to 1',
      'Push 1 moved to 2',
      'Push 2 (Kênh chính): switched off',
    ]);
    // Two that show alike, one turned on and the other off: their URLs alone say nothing.
    const two = (a: boolean, b: boolean) =>
      push({ url: u, name: 'a', disabled: a }, { url: u, name: 'b', disabled: b });
    expect(effects(two(false, true), two(true, false))[1]).toBe('Pushes start or stop.');
    expect(
      lines(before, push({ url: u }, { url: 'rtmp://h/b' }, { url: 'rtmp://h/c', name: 'c', disabled: true })),
    ).toEqual([expect.stringMatching(/^Push 3 \(c\) added, switched off: rtmp:\/\/h\//)]);
  });

  it('two unnamed pushes that show alike pair in order, as the server reads them: switched, not moved', () => {
    const u = 'rtmp://h/live/abxxxxx';
    const push = (...p: { url: string; name?: string; disabled?: boolean }[]) =>
      ({ ...one, outputs: { hls: true, push: p } }) as Stream;
    const on = { url: u };
    const off = { url: u, disabled: true };
    const other = { url: 'rtmp://h/b' };
    const swapped = ['Push 1: switched off', 'Push 2: switched on'];
    expect(lines(push(on, off), push(off, on))).toEqual(swapped);
    expect(effects(push(on, off), push(off, on))[1]).toBe('Pushes start or stop.');
    // In order among themselves, wherever another push goes.
    expect(lines(push(on, off, other), push(other, off, on))).toEqual([
      'Push 3 moved to 1',
      'Push 1 moved to 2',
      'Push 2: switched off',
      'Push 2 moved to 3',
      'Push 3: switched on',
    ]);
    // One of them gone: the one that is left as it was is the one kept.
    expect(lines(push(on, off), push(off))).toEqual([expect.stringMatching(/^Push 1 removed: /), 'Push 2 moved to 1']);
    // The first of two named, and switched off with it: the server gives both keys back in order.
    const first = 'Push 1: Name: None → a';
    expect(lines(push(on, on), push({ ...on, name: 'a' }, on))).toEqual([first]);
    expect(lines(push(on, on), push(on, { ...on, name: 'a' }))).toEqual(['Push 2: Name: None → a']);
    expect(lines(push(on, on), push({ ...off, name: 'a' }, on))).toEqual([first, 'Push 1 (a): switched off']);
    // A name both sides have goes first, wherever it stands; the rest keep their order.
    const b = { ...on, name: 'b' };
    expect(lines(push(b, on, on), push({ ...on, name: 'c' }, on, b))).toEqual([
      'Push 2 moved to 1',
      'Push 1: Name: None → c',
      'Push 3 moved to 2',
      'Push 1 moved to 3',
    ]);
    // Another of the same URL gone: those of one name, or none, still pair in order.
    expect(lines(push(on, off, b), push(off, on))).toEqual([expect.stringMatching(/^Push 3 .*removed/), ...swapped]);
    // Nothing turns when one is on, one is off, and another push is named.
    expect(effects(push(on, off, other), push(on, off, { ...other, name: 'b' }))[1]).toBe(PUSH_KEPT_LINE);
  });
});
