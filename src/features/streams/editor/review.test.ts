import { describe, expect, it } from 'vitest';
import type { Stream } from '../../../api/queries';
import { changeLines, effectsOf, knownUrls, prettyDoc, reviewDoc } from './review';

const NONE = new Set<string>();
const lines = (r: ReturnType<typeof changeLines>) => r.flatMap((s) => s.lines);
const ctx = (base: Stream, resolved: Stream = base) => ({ isNew: false, base, resolved });

describe('reviewDoc', () => {
  it('a typed passphrase, header value and URL password read "(replaced)"; xxxxx stays xxxxx', () => {
    const doc: Stream = {
      name: 'a',
      inputs: [{ url: 'rtsp://u:S3cretPw@h/s', headers: { A: 'typedValue', B: 'xxxxx' } }],
      outputs: { srt: true, srt_passphrase: 'typedPassphrase' },
    };
    const text = JSON.stringify(reviewDoc(doc, NONE));
    expect(text).not.toMatch(/S3cretPw|typedValue|typedPassphrase/);
    const r = reviewDoc(doc, NONE);
    expect(r.outputs?.srt_passphrase).toBe('(replaced)');
    expect(r.inputs?.[0]?.headers).toEqual({ A: '(replaced)', B: 'xxxxx' });
    expect(r.inputs?.[0]?.url).toMatch(/\(replaced\)$/);
    expect(reviewDoc({ outputs: { srt_passphrase: 'xxxxx' } }, NONE).outputs?.srt_passphrase).toBe('xxxxx');
  });

  it('an rtmp push URL typed with a key reads rtmp://h/live/abxxxxx (replaced)', () => {
    const r = reviewDoc({ outputs: { push: [{ url: 'rtmp://h/live/abcdef' }] } }, NONE);
    expect(r.outputs?.push?.[0]?.url).toBe('rtmp://h/live/abxxxxx (replaced)');
  });

  it('a typed srt input with streamid=publish:live/key is masked and marked (replaced)', () => {
    const r = reviewDoc({ inputs: [{ url: 'srt://h:9000?streamid=publish:live/key' }] }, NONE);
    expect(r.inputs?.[0]?.url).toBe('srt://h:9000?streamid=publish:live/kexxxxx (replaced)');
  });

  it('a stored URL (in known) is unchanged, its abxxxxx included', () => {
    const stored: Stream = {
      inputs: [{ url: 'rtmp://h/live/abxxxxx' }],
      outputs: { push: [{ url: 'rtmp://p/x/cdxxxxx' }] },
    };
    expect(reviewDoc(stored, knownUrls(stored))).toEqual(stored);
  });
});

describe('changeLines', () => {
  it('a typed rtmp push reads "Push 1 added: rtmp://h/live/abxxxxx (replaced)"; clearing an inherited tag reads "Language tag: en → Not declared"', () => {
    const base: Stream = { name: 'a', inputs: [{ url: 'x' }] };
    const doc: Stream = { ...base, outputs: { push: [{ url: 'rtmp://h/live/abcdef' }] } };
    expect(lines(changeLines(base, doc, knownUrls(base)))).toContain('Push 1 added: rtmp://h/live/abxxxxx (replaced)');
    const raw: Stream = { name: 'a', template: 't' };
    const res: Stream = { ...raw, audio_language: 'en' };
    expect(lines(changeLines(raw, { ...raw, audio_language: '' }, NONE, res))).toContain(
      'Language tag: en → Not declared',
    );
  });

  it('a typed header value and push key read "(replaced)" in the review, the push URL as rtmp://127.0.0.1:9/live/abxxxxx (replaced); a renamed header\'s line reads "removed" and "added"', () => {
    const base: Stream = { name: 'a', inputs: [{ url: 'http://h/a', headers: { 'X-Old': 'xxxxx' } }] };
    const doc: Stream = {
      name: 'a',
      inputs: [{ url: 'http://h/a', headers: { 'X-New': 'xxxxx', 'X-Typed': 'TypedHeaderValue1' } }],
      outputs: { push: [{ url: 'rtmp://127.0.0.1:9/live/abTypedKey99' }] },
    };
    const known = knownUrls(base);
    const shown = reviewDoc(doc, known);
    expect(JSON.stringify(shown)).not.toMatch(/TypedHeaderValue1|TypedKey99/);
    expect(shown.inputs?.[0]?.headers?.['X-Typed']).toBe('(replaced)');
    expect(shown.outputs?.push?.[0]?.url).toBe('rtmp://127.0.0.1:9/live/abxxxxx (replaced)');
    const l = lines(changeLines(base, doc, known));
    expect(l).toContain('Input 1, header X-Old: removed');
    expect(l).toContain('Input 1, header X-New: added');
    expect(l).toContain('Input 1, header X-Typed: added');
    expect(l).toContain('Push 1 added: rtmp://127.0.0.1:9/live/abxxxxx (replaced)');
    expect(l.join('\n')).not.toMatch(/TypedHeaderValue1|TypedKey99/);
  });

  it('prettyDoc sorts keys, so two documents that differ only in key order give equal text', () => {
    expect(prettyDoc({ name: 'a', outputs: { hls: true, dash: true } })).toBe(
      prettyDoc({ outputs: { dash: true, hls: true }, name: 'a' }),
    );
  });

  it('"HLS: Off → On", "Input 3 added: …", "Input 2 removed: …", "Input 1 moved to 2", a URL change redacted, "SRT passphrase: replaced" and no line for a kept secret', () => {
    const base: Stream = {
      name: 'a',
      inputs: [{ url: 'srt://a' }, { url: 'srt://b' }],
      outputs: { srt: true, srt_passphrase: 'xxxxx' },
    };
    const known = knownUrls(base);
    const hls = changeLines(base, { ...base, outputs: { ...base.outputs, hls: true } }, known);
    expect(lines(hls)).toEqual(['HLS: Off → On']);
    expect(hls[0]?.section).toBe('outputs');

    const added = lines(changeLines(base, { ...base, inputs: [...(base.inputs ?? []), { url: 'srt://c' }] }, known));
    expect(added).toEqual(['Input 3 added: srt://c']);
    const removed = lines(changeLines(base, { ...base, inputs: [{ url: 'srt://a' }] }, known));
    expect(removed).toEqual(['Input 2 removed: srt://b']);
    const moved = lines(changeLines(base, { ...base, inputs: [{ url: 'srt://b' }, { url: 'srt://a' }] }, known));
    expect(moved).toContain('Input 1 moved to 2');
    const url = lines(
      changeLines(base, { ...base, inputs: [{ url: 'rtsp://u:S3cret@h/s' }, { url: 'srt://b' }] }, known),
    );
    expect(url.join('\n')).not.toContain('S3cret');
    expect(url.join('\n')).toMatch(/Input 1(?: added|: URL)/);
    expect(lines(changeLines(base, { ...base, outputs: { srt: true, srt_passphrase: 'newOne' } }, known))).toEqual([
      'SRT passphrase: replaced',
    ]);
    expect(lines(changeLines(base, base, known))).toEqual([]);
  });

  it('changeLines for a new stream lists every set field', () => {
    const doc: Stream = { name: 'n1', inputs: [{ url: 'srt://a' }], outputs: { hls: true, srt: true } };
    expect(lines(changeLines({}, doc, NONE))).toEqual(['Name: n1', 'Input 1 added: srt://a', 'HLS: On', 'SRT: On']);
  });

  it('words an absent leaf as its zero value: adding audio_language "en" to a stream that stores none reads "Language tag: Not declared → en"', () => {
    const base: Stream = { name: 'a', inputs: [{ url: 'x' }] };
    expect(lines(changeLines(base, { ...base, audio_language: 'en' }, NONE))).toEqual([
      'Language tag: Not declared → en',
    ]);
  });

  it('with no template gives no "from {t} again" line for a unit left out; its leaves read "HLS: On → Off"', () => {
    const base: Stream = { name: 'a', inputs: [{ url: 'x' }], outputs: { hls: true } };
    expect(lines(changeLines(base, { name: 'a', inputs: [{ url: 'x' }] }, NONE))).toEqual(['HLS: On → Off']);
  });

  it('a unit reset to the template reads "from t again"; a written inherited unit says it is no longer inherited', () => {
    const base: Stream = { name: 'a', template: 't', outputs: { hls: true } };
    expect(lines(changeLines(base, { name: 'a', template: 't' }, NONE, base))).toEqual(['Outputs: from t again']);
    const raw: Stream = { name: 'a', template: 't' };
    const res: Stream = { ...raw, outputs: { hls: true } };
    expect(lines(changeLines(raw, { ...raw, outputs: { hls: true, dash: true } }, NONE, res))).toEqual([
      'Outputs: written here, no longer inherited from t',
      'DASH: Off → On',
    ]);
  });

  it('a rung change names the rung and field', () => {
    const base: Stream = { name: 'a', transcode: { renditions: [{ label: 'hd', height: 720 }] } };
    const doc: Stream = { name: 'a', transcode: { renditions: [{ label: 'hd', height: 1080 }, { label: 'sd' }] } };
    const l = lines(changeLines(base, doc, NONE));
    expect(l).toContain('Rendition 2 added: sd');
    expect(l.some((x) => x.startsWith('Rendition 1: Height (px):'))).toBe(true);
  });

  it("a rung's v2.0.1 fields are named, with the defaults that change with the codec", () => {
    const base: Stream = { name: 'a', transcode: { renditions: [{ label: 'hd', height: 720 }] } };
    const doc: Stream = {
      name: 'a',
      transcode: {
        renditions: [
          { label: 'hd', codec: 'h265', profile: 'main10', level: '5.1', width: 1280, height: 720, framerate: '25' },
        ],
      },
    };
    expect(lines(changeLines(base, doc, NONE))).toEqual([
      'Rendition 1: Codec: H.264 (default) → H.265 (HEVC)',
      'Rendition 1: Encoder: x264 (default) → x265 (default)',
      'Rendition 1: Profile: Default (high) → Main 10 (10-bit)',
      'Rendition 1: Level: Auto → 5.1',
      'Rendition 1: Width (px): Not set → 1280 px',
      'Rendition 1: Fit: Not set → Pad (default)',
      'Rendition 1: Frame rate: Source → 25 fps',
    ]);
  });
});

describe('effectsOf', () => {
  const base: Stream = { name: 'a', inputs: [{ url: 'x' }], outputs: { hls: true } };

  it('mirrors spec.Diff: an outputs-only change is "Applied in place"; an input change is "Applied to the running stream"; a ladder change is "rebuilt" with "The transcoder restarts."; layout [video, audio] against none is no change; an unknown unit says the server decides', () => {
    const outs = effectsOf(base, { ...base, outputs: {} }, ctx(base));
    expect(outs[0]).toBe('Applied in place: the stream keeps running.');
    expect(outs).toContain('Viewers of HLS are cut off.');
    expect(effectsOf(base, { ...base, inputs: [{ url: 'y' }] }, ctx(base))[0]).toBe(
      'Applied to the running stream: its viewers keep playing.',
    );
    expect(effectsOf(base, { ...base, transcode: { renditions: [{ label: 'a' }] } }, ctx(base))).toEqual([
      'The stream is rebuilt: its viewers reconnect.',
      'The transcoder restarts.',
    ]);
    expect(effectsOf(base, { ...base, layout: ['video', 'audio'] }, ctx(base))).toEqual([
      'Nothing changes in how it runs.',
    ]);
    const raw: Stream = { name: 'a', template: 't', inputs: [{ url: 'x' }] };
    expect(effectsOf(raw, { ...raw, template: 'u' }, ctx(raw))[0]).toMatch(/^The server decides how this applies/);
  });

  it('disabled to disabled stays disabled; enabled to disabled stops; disabled to enabled starts; new disabled is created disabled', () => {
    const off = { ...base, disabled: true };
    expect(effectsOf(off, off, ctx(off))[0]).toMatch(/^It stays disabled/);
    expect(effectsOf(base, off, ctx(base))[0]).toMatch(/^It stops/);
    expect(effectsOf(off, base, ctx(off))[0]).toMatch(/^It starts/);
    expect(effectsOf(null, off, { isNew: true, base: {}, resolved: undefined })[0]).toBe(
      'It is created disabled: nothing runs.',
    );
    expect(effectsOf(null, base, { isNew: true, base: {}, resolved: undefined })[0]).toMatch(
      /^It is created and starts/,
    );
  });

  it('recording starting and a play token are worded', () => {
    expect(effectsOf(base, { ...base, dvr: { retention_hours: 2 } }, ctx(base))).toContain('Recording starts.');
    expect(effectsOf(base, { ...base, outputs: { hls: true, play_auth: true } }, ctx(base))).toContain(
      'Viewers without a play token are cut off.',
    );
  });
  it('a ladder change says the stream is rebuilt and the transcoder restarts; a watermark change with a ladder on both sides is applied to the running stream', () => {
    const lad: Stream = { ...base, transcode: { renditions: [{ label: 'hd', height: 720, bitrate_kbps: 2500 }] } };
    const audio = { ...lad, transcode: { ...lad.transcode, audio: { bitrate_kbps: 96 } } };
    expect(effectsOf(lad, audio, ctx(lad))).toEqual([
      'The stream is rebuilt: its viewers reconnect.',
      'The transcoder restarts.',
    ]);
    const wm = { ...lad, transcode: { ...lad.transcode, watermark: { text: 'x' } } };
    expect(effectsOf(lad, wm, ctx(lad))[0]).toBe('Applied to the running stream: its viewers keep playing.');
    expect(changeLines(lad, wm, NONE).find((s) => s.section === 'watermark')?.lines).toEqual(['Text: None → x']);
  });
});
