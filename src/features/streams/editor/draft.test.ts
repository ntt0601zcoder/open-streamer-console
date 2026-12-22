import { describe, expect, it } from 'vitest';
import type { Stream } from '../../../api/queries';
import { type Draft, dropRow, fromDoc, isOff, prepare, rowMap, sameDraft, settle, toDoc, toKey } from './draft';
import type { CheckContext } from './effective';

const FULL: Stream = {
  name: 'cam1',
  template: 'cams',
  disabled: true,
  inputs: [
    { url: 'rtsp://a/1', timeout_sec: 7, program: 2, pids: [256, 257], headers: { 'X-A': 'xxxxx', Host2: 'v' } },
    { url: 'srt://b:9000' },
  ],
  layout: ['video'],
  audio_language: 'vi',
  outputs: {
    hls: true,
    dash: true,
    srt: true,
    play_auth: true,
    srt_passphrase: 'xxxxx',
    push: [{ url: 'rtmp://p/live/abxxxxx' }],
  },
  transcode: {
    renditions: [
      { label: '720p', height: 720, bitrate_kbps: 2500, b_frames: -1, encoder: 'nvenc', no_fallback: true },
      { label: 'copy', copy: true },
    ],
    audio: { bitrate_kbps: 96, channels: 2 },
    watermark: { text: 'LIVE', position: 'br', opacity_pct: 60 },
    video: { deinterlace: 'auto', keyframe_interval_sec: 2 },
  },
  dvr: { retention_hours: 2, max_size_mb: 200 },
  playback_policy: 'geo',
  thumbnail: { interval_sec: 30, height: 240, quality: 70 },
};

const ctx = (base: Stream, resolved?: Stream): CheckContext => ({ isNew: false, base, resolved: resolved ?? base });

describe('draft', () => {
  it('fromDoc then toDoc gives the document back', () => {
    expect(toDoc(fromDoc(FULL), FULL)).toEqual(FULL);
    expect(fromDoc(FULL).inputs?.[0]?.pids).toBe('256, 257');
    expect(fromDoc(FULL).renditions?.[0]?.bframes).toBe('-1');
  });

  it('fromDoc and toDoc round-trip playback_policy: own, off and inherited', () => {
    const base: Stream = { name: 'a', template: 't', inputs: [{ url: 'x' }] };
    for (const [doc, policy] of [
      [{ ...base, playback_policy: 'geo' }, { code: 'geo' }],
      [{ ...base, playback_policy: '' }, { code: '' }],
      [base, undefined],
    ] as const) {
      const d = fromDoc(doc);
      expect(d.policy).toEqual(policy);
      expect(toDoc(d, base)).toEqual(doc);
    }
    expect(isOff('playback_policy', '')).toBe(true);
    expect(isOff('playback_policy', 'geo')).toBe(false);
    // With no template off is not written, unless the stream stores it so.
    const own: Stream = { name: 'a', inputs: [{ url: 'x' }] };
    const off = { ...fromDoc(own), policy: { code: '' } };
    expect(toDoc(off, own)).toEqual(own);
    expect(toDoc(off, { ...own, playback_policy: '' })).toEqual({ ...own, playback_policy: '' });
  });

  it('toDoc keeps an empty row, a half-typed number as its text, and a unit with all fields empty as {}', () => {
    const d = fromDoc({ name: 'a', template: 't', inputs: [{ url: 'x' }] });
    const inputs = [...(d.inputs ?? [])];
    inputs.push({ id: 'n1', url: '', timeout: '1a', program: '', pids: '', headers: [] });
    const doc = toDoc({ ...d, inputs, dvr: { retention: '', max_size: '', record: '' } }, {});
    expect(doc.inputs).toEqual([{ url: 'x' }, { url: '', timeout_sec: '1a' }]);
    expect(doc.dvr).toEqual({});
  });

  it('sameDraft ignores ids; two drafts that differ only by an empty row differ', () => {
    const a = fromDoc(FULL);
    const b = fromDoc(FULL);
    expect(a.inputs?.[0]?.id).not.toBe(b.inputs?.[0]?.id);
    expect(sameDraft(a, b, FULL)).toBe(true);
    const c: Draft = {
      ...b,
      inputs: [...(b.inputs ?? []), { id: 'z', url: '', timeout: '', program: '', pids: '', headers: [] }],
    };
    expect(sameDraft(a, c, FULL)).toBe(false);
  });

  it('prepare: "abc" in Start limit gives "A whole number from 0 to 300." on inputs.@id.timeout_sec', () => {
    const d = fromDoc({ name: 'a', inputs: [{ url: 'x' }] });
    const row = d.inputs?.[0];
    if (row === undefined) throw new Error('no row');
    const p = prepare({ ...d, inputs: [{ ...row, timeout: 'abc' }] }, ctx({ name: 'a', inputs: [{ url: 'x' }] }));
    expect(p.errors[`inputs.@${row.id}.timeout_sec`]).toBe('A whole number from 0 to 300.');
  });

  it('prepare: B-frames that are no whole number get the text of the server they go to', () => {
    const base: Stream = {
      name: 'a',
      inputs: [{ url: 'x' }],
      transcode: { renditions: [{ label: 'hd', height: 720, bitrate_kbps: 2500 }] },
    };
    const d = fromDoc(base);
    const bad = { ...d, renditions: (d.renditions ?? []).map((r) => ({ ...r, bframes: '1.5' })) };
    const key = `transcode.renditions.@${d.renditions?.[0]?.id}.b_frames`;
    expect(prepare(bad, ctx(base)).errors[key]).toBe('-1 to 3.');
    expect(prepare(bad, { ...ctx(base), v201: false }).errors[key]).toBe('B-frames go from none to 3.');
  });

  it('prepare: an empty URL gives "Give this input a URL, or remove it." on that row\'s key', () => {
    const base = { name: 'a', inputs: [{ url: 'x' }] };
    const d = fromDoc(base);
    const extra = { id: 'e9', url: '', timeout: '', program: '', pids: '', headers: [] };
    const p = prepare({ ...d, inputs: [...(d.inputs ?? []), extra] }, ctx(base));
    expect(p.errors).toEqual({ 'inputs.@e9.url': 'Give this input a URL, or remove it.' });
  });

  it("toKey maps inputs.2.url to the third row's id, and inputs.0.headers.Host to that input's first row named Host, else host", () => {
    const d = fromDoc({
      name: 'a',
      inputs: [{ url: 'a', headers: { host: 'v', X: 'w' } }, { url: 'b' }, { url: 'c' }],
    });
    const rows = rowMap(d);
    const [r0, , r2] = d.inputs ?? [];
    expect(toKey('inputs.2.url', rows, d)).toBe(`inputs.@${r2?.id}.url`);
    expect(toKey('inputs.0.headers.Host', rows, d)).toBe(`inputs.@${r0?.id}.headers.@${r0?.headers[0]?.id}.name`);
    expect(toKey('inputs.9.url', rows, d)).toBe('inputs.9.url');
    expect(toKey('dvr.max_size_mb', rows, d)).toBe('dvr.max_size_mb');
  });

  it('an error keyed by row id stays with its row after Move input 2 up', () => {
    const base = { name: 'a', inputs: [{ url: 'a' }, { url: '' }] };
    const d = fromDoc(base);
    const p = prepare(d, ctx(base));
    const [r0, r1] = d.inputs ?? [];
    const key = `inputs.@${r1?.id}.url`;
    expect(p.errors[key]).toBeDefined();
    const moved: Draft = { ...d, inputs: [r1, r0].filter((r) => r !== undefined) };
    // The key names the row, not its place.
    expect(moved.inputs?.[0]?.id).toBe(r1?.id);
    expect(dropRow(p.errors, `inputs.@${r1?.id}`)).toEqual({});
  });

  it('audio_language "" under a template round-trips and stays written', () => {
    const base: Stream = { name: 'a', template: 't', audio_language: '' };
    expect(toDoc(fromDoc(base), base)).toEqual(base);
    expect(
      toDoc({ ...fromDoc({ name: 'a', template: 't' }), audio_language: '' }, { name: 'a', template: 't' }),
    ).toEqual({
      name: 'a',
      template: 't',
      audio_language: '',
    });
  });

  it('with no template, an empty tag leaves the key out; a stored "" is written back as stored', () => {
    expect(toDoc({ ...fromDoc({ name: 'a' }), audio_language: '' }, { name: 'a' })).toEqual({ name: 'a' });
    const stored: Stream = { name: 'a', audio_language: '' };
    expect(toDoc(fromDoc(stored), stored)).toEqual(stored);
  });

  it('with no template, HLS on then off leaves outputs out; a stored outputs {} is written back', () => {
    const base: Stream = { name: 'a' };
    const off = {
      hls: false,
      dash: false,
      httpts: false,
      rtmp: false,
      rtsp: false,
      srt: false,
      play_auth: false,
      srt_passphrase: '',
      push: [],
    };
    expect(toDoc({ ...fromDoc(base), outputs: off }, base)).toEqual({ name: 'a' });
    for (const stored of [
      { name: 'a', outputs: {} },
      { name: 'a', dvr: {} },
      { name: 'a', thumbnail: {} },
      { name: 'a', transcode: { renditions: [] } },
    ] as Stream[])
      expect(toDoc(fromDoc(stored), stored)).toEqual(stored);
    expect(toDoc({ ...fromDoc(base), dvr: { retention: '', max_size: '', record: '' } }, base)).toEqual({ name: 'a' });
    expect(toDoc({ ...fromDoc(base), renditions: [] }, base)).toEqual({ name: 'a' });
  });

  it('under a template, HLS on then off writes outputs {}', () => {
    const base: Stream = { name: 'a', template: 't' };
    const off = {
      hls: false,
      dash: false,
      httpts: false,
      rtmp: false,
      rtsp: false,
      srt: false,
      play_auth: false,
      srt_passphrase: '',
      push: [],
    };
    expect(toDoc({ ...fromDoc(base), outputs: off }, base)).toEqual({ name: 'a', template: 't', outputs: {} });
  });

  it('settle: an inputs unit with no rows is absent; with no template a unit at its off value is absent unless the base stores it so; rows and ids are untouched', () => {
    const base: Stream = { name: 'a', dvr: {} };
    const d = fromDoc({ name: 'a', inputs: [{ url: 'x', headers: { A: '1' } }] });
    const s = settle(
      {
        ...d,
        inputs: [],
        thumbnail: { interval: '', height: '', quality: '' },
        dvr: { retention: '', max_size: '', record: '' },
      },
      base,
    );
    expect(s.inputs).toBeUndefined();
    expect(s.thumbnail).toBeUndefined();
    expect(s.dvr).toEqual({ retention: '', max_size: '', record: '' });
    const twice = {
      ...d,
      inputs: [
        {
          ...(d.inputs?.[0] as NonNullable<Draft['inputs']>[number]),
          headers: [
            { id: 'h1', name: 'A', value: '1' },
            { id: 'h2', name: 'a', value: '2' },
          ],
        },
      ],
    };
    expect(settle(twice, base).inputs?.[0]?.headers.map((h) => h.id)).toEqual(['h1', 'h2']);
  });

  it('sameDraft: with no template, a draft that only turned HLS on then off equals fromDoc(base)', () => {
    const base: Stream = { name: 'a', inputs: [{ url: 'x' }] };
    const off = {
      hls: false,
      dash: false,
      httpts: false,
      rtmp: false,
      rtsp: false,
      srt: false,
      play_auth: false,
      srt_passphrase: '',
      push: [],
    };
    expect(sameDraft({ ...fromDoc(base), outputs: off }, fromDoc(base), base)).toBe(true);
  });

  it('two header rows named alike (case ignored) are refused at Save, and an empty name too', () => {
    const base: Stream = { name: 'a', inputs: [{ url: 'x' }] };
    const d = fromDoc(base);
    const row = d.inputs?.[0];
    if (row === undefined) throw new Error('no row');
    const headers = [
      { id: 'h1', name: 'X-A', value: '1' },
      { id: 'h2', name: 'x-a', value: '2' },
      { id: 'h3', name: '', value: '3' },
    ];
    const p = prepare({ ...d, inputs: [{ ...row, headers }] }, ctx(base));
    expect(p.errors[`inputs.@${row.id}.headers.@h2.name`]).toBe('x-a is already a header of this input.');
    expect(p.errors[`inputs.@${row.id}.headers.@h3.name`]).toBe('Give the header a name, or remove the row.');
  });

  it('headers become rows in key order, and rows become the object in row order', () => {
    const base: Stream = { name: 'a', inputs: [{ url: 'http://h/a', headers: { 'X-B': 'xxxxx', 'X-A': 'v' } }] };
    const d = fromDoc(base);
    expect(d.inputs?.[0]?.headers.map((h) => h.name)).toEqual(['X-B', 'X-A']);
    const row = d.inputs?.[0];
    if (row === undefined) throw new Error('no row');
    const swapped = { ...d, inputs: [{ ...row, headers: [...row.headers].reverse() }] };
    expect(Object.keys(toDoc(swapped, base).inputs?.[0]?.headers ?? {})).toEqual(['X-A', 'X-B']);
  });

  it('pids "1, 2,3" become [1, 2, 3] at Save; "1,,x" gives the number error', () => {
    const base: Stream = { name: 'a', inputs: [{ url: 'srt://x' }] };
    const d = fromDoc(base);
    const row = d.inputs?.[0];
    if (row === undefined) throw new Error('no row');
    const ok = prepare({ ...d, inputs: [{ ...row, pids: '1, 2,3' }] }, ctx(base));
    expect(ok.errors).toEqual({});
    expect(ok.doc.inputs?.[0]?.pids).toEqual([1, 2, 3]);
    const bad = prepare({ ...d, inputs: [{ ...row, pids: '1,,x' }] }, ctx(base));
    expect(bad.errors).toEqual({ [`inputs.@${row.id}.pids`]: 'Whole numbers from 0 to 8191, separated by commas.' });
  });

  it("a header row's own checks land on its name or its value; a mask under a changed name or URL is refused", () => {
    const base: Stream = { name: 'a', inputs: [{ url: 'http://h/a', headers: { 'X-Api': 'xxxxx' } }] };
    const d = fromDoc(base);
    const row = d.inputs?.[0];
    if (row === undefined) throw new Error('no row');
    const k = (id: string, f: string) => `inputs.@${row.id}.headers.@${id}.${f}`;
    const headers = [
      { id: 'h1', name: 'X Bad', value: 'v' },
      { id: 'h2', name: 'X-Two', value: 'Bearer xxxxx' },
      { id: 'h3', name: 'X-Api2', value: 'xxxxx' },
    ];
    const p = prepare({ ...d, inputs: [{ ...row, headers }] }, ctx(base));
    expect(p.errors).toEqual({
      [k('h1', 'name')]: "A header name holds letters, digits and ! # $ % & ' * + - . ^ _ ` | ~ only, with no spaces.",
      [k('h2', 'value')]: "A value can't hold xxxxx beside other text: type the whole value.",
      [k('h3', 'value')]:
        'xxxxx keeps a stored value only under its stored name: type the value, or set the name back.',
    });
    const moved = prepare({ ...d, inputs: [{ ...row, url: 'http://h/other' }] }, ctx(base));
    expect(moved.errors).toEqual({
      [`inputs.@${row.id}.headers.@${row.headers[0]?.id}.value`]:
        "This input's URL changed: type this header's value again, or set the URL back.",
    });
    expect(prepare(d, ctx(base)).errors).toEqual({});
  });
  it('a ladder of two rungs round-trips through fromDoc and toDoc; no rung with a template writes renditions: []', () => {
    const base: Stream = {
      name: 'a',
      template: 't',
      transcode: {
        renditions: [
          { label: 'hd', height: 1080, bitrate_kbps: 4500, max_bitrate_kbps: 6000, preset: 'fast', b_frames: 2 },
          { label: 'src', copy: true },
        ],
      },
    };
    const d = fromDoc(base);
    expect(d.renditions?.map((r) => [r.label, r.height, r.bitrate, r.peak, r.preset, r.bframes, r.copy])).toEqual([
      ['hd', '1080', '4500', '6000', 'fast', '2', false],
      ['src', '', '', '', '', '', true],
    ]);
    expect(toDoc(d, base)).toEqual(base);
    expect(toDoc({ ...d, renditions: [] }, base).transcode).toEqual({ renditions: [] });
    // With no template, no rung leaves the key out, unless the base stores [] (the off-value rule).
    const plain = { ...d, template: '' };
    expect(toDoc({ ...plain, renditions: [] }, { name: 'a' }).transcode).toBeUndefined();
    expect(toDoc({ ...plain, renditions: [] }, { name: 'a', transcode: { renditions: [] } }).transcode).toEqual({
      renditions: [],
    });
  });

  it('a rung with every new field round-trips; framerate stays a string and width a number', () => {
    const base: Stream = {
      name: 'a',
      transcode: {
        renditions: [
          {
            label: 'hd',
            codec: 'h265',
            encoder: 'nvenc',
            preset: 'p5',
            profile: 'main10',
            level: '5.1',
            width: 1920,
            height: 1080,
            resize_mode: 'crop',
            framerate: '25',
            bitrate_kbps: 6000,
          },
          { label: 'sd', codec: 'av1', width: 854, framerate: '30000/1001', bitrate_kbps: 900 },
        ],
      },
    };
    const d = fromDoc(base);
    expect(d.renditions?.[0]).toMatchObject({
      codec: 'h265',
      profile: 'main10',
      level: '5.1',
      width: '1920',
      resize: 'crop',
      framerate: '25',
    });
    expect(toDoc(d, base)).toEqual(base);
    const r = toDoc(d, base).transcode?.renditions?.[0];
    expect([r?.framerate, r?.width]).toEqual(['25', 1920]);
    // Empty fields are left out.
    const plain: Stream = { name: 'a', transcode: { renditions: [{ label: 'x', height: 720, bitrate_kbps: 1 }] } };
    expect(toDoc(fromDoc(plain), plain)).toEqual(plain);
  });

  it('video round-trips; progressive and 0 count as off', () => {
    const base: Stream = {
      name: 'a',
      transcode: {
        renditions: [{ label: 'x', height: 720, bitrate_kbps: 1 }],
        video: { deinterlace: 'tff', keyframe_interval_sec: 4 },
      },
    };
    const d = fromDoc(base);
    expect(d.video).toEqual({ deinterlace: 'tff', keyframe: '4' });
    expect(toDoc(d, base)).toEqual(base);

    expect(isOff('transcode.video', {})).toBe(true);
    expect(isOff('transcode.video', { deinterlace: 'progressive', keyframe_interval_sec: 0 })).toBe(true);
    expect(isOff('transcode.video', { deinterlace: 'auto' })).toBe(false);
    expect(isOff('transcode.video', { keyframe_interval_sec: 1 })).toBe(false);

    // With no template an off video is left out, or given back as stored; a template's is written off.
    const off = { ...d, video: { deinterlace: 'progressive' as const, keyframe: '0' } };
    expect(toDoc(off, base).transcode?.video).toBeUndefined();
    const stored: Stream = { ...base, transcode: { ...base.transcode, video: { deinterlace: 'progressive' } } };
    expect(toDoc(fromDoc(stored), stored)).toEqual(stored);
    expect(toDoc({ ...d, template: 't', video: { deinterlace: '', keyframe: '' } }, base).transcode?.video).toEqual({});
  });

  it('an interval that is no number is refused, on its field', () => {
    const base: Stream = { name: 'a', inputs: [{ url: 'x' }] };
    const d = fromDoc({ ...base, transcode: { renditions: [{ label: 'x', height: 720, bitrate_kbps: 1 }] } });
    expect(prepare({ ...d, video: { deinterlace: '', keyframe: '2.5' } }, ctx(base)).errors).toEqual({
      'transcode.video.keyframe_interval_sec': 'A whole number of seconds from 0 to 10 (0 follows the source).',
    });
  });

  it("a side that is no number is refused in its codec's words", () => {
    const base: Stream = { name: 'a', inputs: [{ url: 'x' }] };
    const d = fromDoc({ ...base, transcode: { renditions: [{ label: 'x', codec: 'h265', bitrate_kbps: 1 }] } });
    const [r] = d.renditions ?? [];
    if (r === undefined) throw new Error('no rung');
    const p = prepare({ ...d, renditions: [{ ...r, width: '12a', height: '72o' }] }, ctx(base));
    expect(p.errors).toEqual({
      [`transcode.renditions.@${r.id}.width`]: 'An even whole number from 64 to 7680.',
      [`transcode.renditions.@${r.id}.height`]: 'An even whole number from 64 to 4320.',
    });
  });

  it("the watermark's kind: fromDoc reads it from the image or the text; a kind chosen with nothing filled in is refused at Save, and is not sent", () => {
    expect(fromDoc({ transcode: { watermark: { image: 'logo.png' } } }).watermark?.kind).toBe('image');
    expect(fromDoc({ transcode: { watermark: { text: 'x' } } }).watermark?.kind).toBe('text');
    expect(fromDoc({ transcode: { watermark: {} } }).watermark?.kind).toBeUndefined();
    const base: Stream = {
      name: 'a',
      template: 't',
      inputs: [{ url: 'srt://x' }],
      transcode: { renditions: [{ label: 'hd', height: 720, bitrate_kbps: 2500 }] },
    };
    const wm = {
      text: '',
      image: '',
      font: '',
      position: 'br',
      opacity: '',
      size: '',
      time_zone: '',
      marginX: '',
      marginY: '',
    };
    const img = prepare({ ...fromDoc(base), watermark: { ...wm, kind: 'image' } }, ctx(base));
    expect(img.errors).toEqual({ 'transcode.watermark.image': 'Choose an image.' });
    expect(img.doc.transcode?.watermark).toEqual({ position: 'br' });
    const txt = prepare({ ...fromDoc(base), watermark: { ...wm, kind: 'text' } }, ctx(base));
    expect(txt.errors).toEqual({ 'transcode.watermark.text': 'Type the text to draw.' });
  });
});
