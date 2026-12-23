import { describe, expect, it } from 'vitest';
import { errorsByField } from '../actions';
import { FIELD_PATHS } from '../config/sections';
import { fromDoc } from './draft';
import { editorFields, FIELD_SPECS, formGaps, hasControl, labelOf, placeCheck, placeServerErrors } from './fields';

describe('fields', () => {
  it('FIELD_SPECS covers FIELD_PATHS exactly once each', () => {
    expect(FIELD_SPECS.map((s) => s.path).sort()).toEqual([...FIELD_PATHS].sort());
  });

  it('every 8b spec has its control; 8c and 8d specs are listed with their task', () => {
    const b = FIELD_SPECS.filter((s) => s.task === '8b').map((s) => s.path);
    expect(b).toEqual([
      'name',
      'template',
      'disabled',
      'inputs[].url',
      'inputs[].timeout_sec',
      'layout',
      'audio_language',
      'outputs.hls',
      'outputs.dash',
      'outputs.httpts',
      'outputs.rtmp',
      'outputs.rtsp',
      'outputs.srt',
    ]);
    for (const s of FIELD_SPECS) expect(['8b', '8c', '8d', '11', '13', '14', 'W1']).toContain(s.task);
    expect(FIELD_SPECS.find((s) => s.path === 'outputs.srt_passphrase')?.task).toBe('8c');
    expect(FIELD_SPECS.find((s) => s.path === 'transcode.watermark.text')?.task).toBe('8d');
  });

  it('editorFields expands indexes for the document', () => {
    const f = editorFields({ inputs: [{ url: 'a', headers: { 'X-Osc': 'v' } }, { url: 'b' }] });
    expect(f).toContain('inputs.1.headers');
    expect(f).toContain('inputs.0.headers.X-Osc');
    expect(f).not.toContain('inputs.2.url');
    expect(f).toContain('outputs.push');
  });

  it('errorsByField puts inputs[1].pids[0] on inputs.1.pids, outputs.push[0].url on outputs.push.0.url, and thumbnail: … on thumbnail', () => {
    const doc = { inputs: [{ url: 'a' }, { url: 'b' }], outputs: { push: [{ url: 'rtmp://x' }] } };
    const f = editorFields(doc);
    expect(Object.keys(errorsByField(['stream "a": inputs[1].pids[0]: must be at most 8191'], f))).toEqual([
      'inputs.1.pids',
    ]);
    expect(Object.keys(errorsByField(['stream "a": outputs.push[0].url: scheme not allowed'], f))).toEqual([
      'outputs.push.0.url',
    ]);
    expect(Object.keys(errorsByField(['stream "a": thumbnail: interval_sec must be at least 1'], f))).toEqual([
      'thumbnail',
    ]);
  });

  it('placeCheck puts a watermark check on transcode.watermark, a thumbnail check on thumbnail, and another transcode check on transcode', () => {
    expect(
      placeCheck('transcode', 'stream "cam1": check: transcode: transcode: new: watermark: font "x" is not installed'),
    ).toBe('transcode.watermark');
    expect(
      placeCheck('transcode', 'stream "cam1": check: transcode: transcode: new: thumbnail: height must be even'),
    ).toBe('thumbnail');
    expect(placeCheck('transcode', 'stream "cam1": check: transcode: no encoder nvenc on this host')).toBe('transcode');
    expect(placeCheck('outputs.hls', 'whatever')).toBe('outputs.hls');
    const { placed, unplaced } = placeServerErrors(
      ['stream "cam1": check: transcode: transcode: new: thumbnail: height must be even', 'something else'],
      { name: 'cam1' },
    );
    expect(Object.keys(placed)).toEqual(['thumbnail']);
    expect(unplaced).toEqual(['something else']);
  });

  it('labelOf words a row key, and hasControl tells the controls on the page from the rest', () => {
    const d = fromDoc({ name: 'a', inputs: [{ url: 'a' }, { url: 'b' }] });
    const id = d.inputs?.[1]?.id ?? '';
    expect(labelOf(`inputs.@${id}.url`, d)).toBe('Input 2 URL');
    expect(labelOf(`inputs.@${id}.timeout_sec`, d)).toBe('Input 2: Start limit (s)');
    expect(labelOf('outputs', d)).toBe('Outputs');
    expect(hasControl(`inputs.@${id}.url`, false)).toBe(true);
    expect(hasControl('name', false)).toBe(false);
    expect(hasControl('name', true)).toBe(true);
  });

  it('formGaps names unknown keys and wrong types', () => {
    expect(
      formGaps({ name: 'a', bogus: 1, inputs: [{ url: 'x', timeout_sec: 'abc' }], outputs: { hls: 'yes' } }),
    ).toEqual({
      unknown: ['bogus'],
      types: { 'inputs.0.timeout_sec': 'Expected a whole number.', 'outputs.hls': 'Expected true or false.' },
    });
  });

  it("an older server's form can't show a rung's v2.0.1 fields", () => {
    const doc = {
      transcode: {
        renditions: [
          { label: 'a', codec: 'h265', profile: 'main', level: '4.0', width: 2, resize_mode: 'pad', framerate: '25' },
        ],
      },
    };
    expect(formGaps(doc)).toEqual({ unknown: [], types: {} });
    expect(formGaps(doc, false).unknown.map((p) => p.split('.').at(-1))).toEqual([
      'codec',
      'profile',
      'level',
      'width',
      'resize_mode',
      'framerate',
    ]);
    // A number is not a frame rate: the server takes a string.
    expect(formGaps({ transcode: { renditions: [{ label: 'a', framerate: 25 }] } }).types).toEqual({
      'transcode.renditions.0.framerate': 'Expected text.',
    });
  });

  it("a 422 on transcode.video lands on its control, or on the unit; an older server's form can't show the unit", () => {
    const doc = { name: 'a', transcode: { video: { keyframe_interval_sec: 11 } } };
    const { placed, unplaced } = placeServerErrors(
      [
        'stream "a": transcode.video.keyframe_interval_sec: 11, want 0 to 10',
        'stream "a": transcode.video.deinterlace: "yes", want auto, tff, bff or progressive',
        'stream "a": transcode.video: needs transcode.renditions',
      ],
      doc,
    );
    expect(Object.keys(placed)).toEqual([
      'transcode.video.keyframe_interval_sec',
      'transcode.video.deinterlace',
      'transcode.video',
    ]);
    expect(unplaced).toEqual([]);
    const d = fromDoc(doc);
    expect(Object.keys(placed).map((k) => labelOf(k, d))).toEqual(['Key frame every', 'Deinterlace', 'Video']);
    for (const k of Object.keys(placed)) expect(hasControl(k, false), k).toBe(true);

    expect(formGaps(doc)).toEqual({ unknown: [], types: {} });
    expect(formGaps(doc, false).unknown).toEqual(['transcode.video']);
    expect(formGaps({ transcode: { video: { keyframe_interval_sec: '4' } } }).types).toEqual({
      'transcode.video.keyframe_interval_sec': 'Expected a whole number.',
    });
  });

  it('a 422 line playback_policy: no policy named "x" lands on the policy select', () => {
    const doc = { name: 'cam1', playback_policy: 'x' };
    const line = 'streams[0] (cam1): line 12: playback_policy: no policy named "x"';
    const { placed, unplaced } = placeServerErrors([line], doc);
    // The document's path is the draft key: the select's data-ekey (Policy.test.tsx checks the control).
    expect(placed).toEqual({ playback_policy: line });
    expect(unplaced).toEqual([]);
    expect(labelOf('playback_policy', fromDoc(doc))).toBe('Playback policy');
    expect(hasControl('playback_policy', false)).toBe(true);
  });

  it("an older server's form can't show a playback policy; one that is no text is refused", () => {
    expect(formGaps({ playback_policy: 'geo' })).toEqual({ unknown: [], types: {} });
    expect(formGaps({ playback_policy: 'geo' }, false).unknown).toEqual(['playback_policy']);
    expect(formGaps({ playback_policy: null }).types).toEqual({ playback_policy: 'Expected text.' });
  });

  it.each([
    ['codec', 'Codec'],
    ['width', 'Width (px)'],
    ['resize_mode', 'Fit'],
    ['framerate', 'Frame rate'],
    ['profile', 'Profile'],
    ['level', 'Level'],
  ])("a 422 on transcode.renditions[1].%s lands on rung 1's control (%s)", (key, label) => {
    const doc = { name: 'a', transcode: { renditions: [{ label: 'hd' }, { label: 'sd' }] } };
    const { placed, unplaced } = placeServerErrors([`stream "a": transcode.renditions[1].${key}: refused`], doc);
    expect(Object.keys(placed)).toEqual([`transcode.renditions.1.${key}`]);
    expect(unplaced).toEqual([]);
    const d = fromDoc(doc);
    expect(labelOf(`transcode.renditions.@${d.renditions?.[1]?.id}.${key}`, d)).toBe(`Rendition 2: ${label}`);
  });

  it('no 8c spec is left pending', () => {
    const d = fromDoc({
      name: 'a',
      inputs: [{ url: 'http://h/a', headers: { 'X-A': 'v' } }],
      outputs: { push: [{ url: 'rtmp://p/live/k' }] },
    });
    const i = d.inputs?.[0]?.id ?? '';
    const h = d.inputs?.[0]?.headers[0]?.id ?? '';
    const p = d.outputs?.push[0]?.id ?? '';
    const keys = FIELD_SPECS.filter((s) => s.task === '8c').map((s) =>
      s.path.replace('inputs[]', `inputs.@${i}`).replace('outputs.push[]', `outputs.push.@${p}`),
    );
    expect(keys).toHaveLength(11);
    for (const k of [
      ...keys,
      `inputs.@${i}.headers.@${h}.name`,
      `inputs.@${i}.headers.@${h}.value`,
      'outputs.push',
      'dvr',
      'thumbnail',
    ])
      expect(hasControl(k, false), k).toBe(true);
    expect(labelOf(`inputs.@${i}.headers.@${h}.value`, d)).toBe('Input 1: Value of header 1');
    expect(labelOf(`outputs.push.@${p}.url`, d)).toBe('Push 1 URL');
  });
  it("FIELD_SPECS has no pending entry left: every path's control is implemented", () => {
    const d = fromDoc({
      name: 'a',
      inputs: [{ url: 'http://h/a', headers: { 'X-A': 'v' } }],
      outputs: { push: [{ url: 'rtmp://p/live/k' }] },
      transcode: { renditions: [{ label: 'hd', height: 720, bitrate_kbps: 2500 }] },
    });
    const i = d.inputs?.[0]?.id ?? '';
    const p = d.outputs?.push[0]?.id ?? '';
    const r = d.renditions?.[0]?.id ?? '';
    const keys = FIELD_SPECS.filter((s) => s.path !== 'name').map((s) =>
      s.path
        .replace('inputs[]', `inputs.@${i}`)
        .replace('outputs.push[]', `outputs.push.@${p}`)
        .replace('transcode.renditions[]', `transcode.renditions.@${r}`),
    );
    expect(keys).toHaveLength(63);
    for (const k of [
      ...keys,
      'transcode',
      'transcode.renditions',
      `transcode.renditions.@${r}`,
      'transcode.audio',
      'transcode.watermark',
    ])
      expect(hasControl(k, false), k).toBe(true);
    expect(labelOf(`transcode.renditions.@${r}.height`, d)).toBe('Rendition 1: Height (px)');
    expect(labelOf('transcode.audio', d)).toBe('Audio');
  });
});
