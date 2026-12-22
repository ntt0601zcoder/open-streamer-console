import { describe, expect, it } from 'vitest';
import type { Stream } from '../../../api/queries';
import { NAME_RULE } from '../actions';
import type { CheckContext } from './effective';
import {
  headerRepeat,
  labelRepeat,
  maskCountWarnings,
  notInAssets,
  pidRepeat,
  TEXT,
  validate,
  warnings,
} from './validate';

const ctx = (base: Stream, resolved: Stream | undefined = base, isNew = false): CheckContext => ({
  isNew,
  base,
  resolved,
});
const one: Stream = { name: 'a', inputs: [{ url: 'srt://x' }] };

describe('validate', () => {
  it('timeout_sec 300 passes, 301 fails', () => {
    expect(validate({ name: 'a', inputs: [{ url: 'x', timeout_sec: 300 }] }, ctx(one))).toEqual({});
    expect(validate({ name: 'a', inputs: [{ url: 'x', timeout_sec: 301 }] }, ctx(one))).toEqual({
      'inputs.0.timeout_sec': TEXT.timeout,
    });
  });

  it('no input and no template fails; no input with an inherited one passes; a 9th input fails with "At most 8 inputs."', () => {
    expect(validate({ name: 'a' }, ctx(one))).toEqual({ inputs: TEXT.noInput });
    const raw: Stream = { name: 'a', template: 't' };
    expect(validate(raw, ctx(raw, { ...raw, inputs: [{ url: 'y' }] }))).toEqual({});
    const nine = Array.from({ length: 9 }, (_, i) => ({ url: `srt://h${i}` }));
    expect(validate({ name: 'a', inputs: nine }, ctx(one)).inputs).toBe('At most 8 inputs.');
  });

  it('a URL of more than 2048 bytes fails', () => {
    expect(validate({ name: 'a', inputs: [{ url: `http://h/${'x'.repeat(2048)}` }] }, ctx(one))).toEqual({
      'inputs.0.url': TEXT.urlLong,
    });
  });

  it('audio_language with layout video only fails', () => {
    expect(validate({ ...one, layout: ['video'], audio_language: 'en' }, ctx(one))).toEqual({
      audio_language: TEXT.noAudio,
    });
  });

  it('audio_language with an inherited video-only layout fails', () => {
    const raw: Stream = { name: 'a', template: 't', inputs: [{ url: 'x' }] };
    expect(validate({ ...raw, audio_language: 'en' }, ctx(raw, { ...raw, layout: ['video'] }))).toEqual({
      audio_language: TEXT.noAudio,
    });
  });

  it('Reset layout to the template, then a language tag: no client error', () => {
    const raw: Stream = { name: 'a', template: 't', inputs: [{ url: 'x' }], layout: ['video'] };
    const doc: Stream = { name: 'a', template: 't', inputs: [{ url: 'x' }], audio_language: 'en' };
    expect(validate(doc, ctx(raw, raw))).toEqual({});
  });

  it('removing every own input of a stream with a template: no client error', () => {
    const raw: Stream = { name: 'a', template: 't', inputs: [{ url: 'x' }] };
    expect(validate({ name: 'a', template: 't' }, ctx(raw, raw))).toEqual({});
  });

  it('audio_language accepts en, vi, zh-Hant-TW and en-u-ca-gregory; refuses e, a 36-byte tag and en_US', () => {
    for (const ok of ['en', 'vi', 'zh-Hant-TW', 'en-u-ca-gregory'])
      expect(validate({ ...one, audio_language: ok }, ctx(one))).toEqual({});
    for (const bad of ['e', `en-${'abcdefgh-'.repeat(3)}abcdef`, 'en_US']) {
      expect(validate({ ...one, audio_language: bad }, ctx(one))).toEqual({ audio_language: TEXT.language });
    }
    expect(new TextEncoder().encode(`en-${'abcdefgh-'.repeat(3)}abcdef`).length).toBe(36);
  });

  it('new stream with a template: no check across units on the client', () => {
    // No input and a tag: the template's inputs and layout are read only after the save.
    const doc: Stream = { name: 'n1', template: 't', audio_language: 'en' };
    expect(validate(doc, ctx({}, undefined, true))).toEqual({});
  });

  it('a new stream needs a name that follows the rule; a template name follows it too', () => {
    expect(validate({ inputs: [{ url: 'x' }] }, ctx({}, undefined, true)).name).toBe(TEXT.name);
    expect(validate({ name: 'Cam', inputs: [{ url: 'x' }] }, ctx({}, undefined, true)).name).toBe(NAME_RULE);
    expect(validate({ ...one, template: 'Bad T' }, ctx(one)).template).toBe(TEXT.template);
  });
});

describe('validate, Task 8c', () => {
  const srt = (p: string): Stream => ({ ...one, outputs: { srt: true, srt_passphrase: p } });
  const stored: Stream = { ...one, outputs: { srt: true, srt_passphrase: 'xxxxx' } };
  const ins = (i: Record<string, unknown>): Stream => ({ name: 'a', inputs: [{ url: 'http://h/a', ...i }] });
  const hdr = (h: Record<string, string>, resolved?: Stream) => {
    const doc = ins({ headers: h });
    return validate(doc, ctx(doc, resolved ?? doc));
  };

  it('passphrase 9 and 80 bytes fail, 10 and 79 pass, a "!" fails, set with SRT off fails', () => {
    expect(validate(srt('a'.repeat(9)), ctx(one))).toEqual({ 'outputs.srt_passphrase': TEXT.passphrase });
    expect(validate(srt('a'.repeat(80)), ctx(one))).toEqual({ 'outputs.srt_passphrase': TEXT.passphrase });
    expect(validate(srt('a'.repeat(10)), ctx(one))).toEqual({});
    expect(validate(srt(`${'A9._~-'.repeat(13)}z`), ctx(one))).toEqual({});
    expect(validate(srt('abcdefghij!'), ctx(one))).toEqual({ 'outputs.srt_passphrase': TEXT.passphrase });
    expect(validate({ ...one, outputs: { srt_passphrase: 'abcdefghij' } }, ctx(one))).toEqual({
      'outputs.srt_passphrase': 'Turn SRT on, or leave this empty.',
    });
    expect(validate({ ...one, outputs: { srt_passphrase: 'xxxxx' } }, ctx(stored))).toEqual({
      'outputs.srt_passphrase': 'Turn SRT on, or leave this empty.',
    });
  });

  it('a stored passphrase "xxxxx" passes; "xxxxx" with no stored passphrase is left to the server', () => {
    expect(validate(stored, ctx(stored))).toEqual({});
    expect(validate(srt('xxxxx'), ctx(one))).toEqual({});
  });

  it('max_size_mb 50 fails, 100 passes, needs retention_hours', () => {
    const dvr = (d: Record<string, number>) => validate({ ...one, dvr: d }, ctx(one));
    expect(dvr({ retention_hours: 2, max_size_mb: 50 })).toEqual({ 'dvr.max_size_mb': TEXT.maxSize });
    expect(dvr({ retention_hours: 2, max_size_mb: 100 })).toEqual({});
    expect(dvr({ max_size_mb: 100 })).toEqual({ 'dvr.max_size_mb': TEXT.maxSizeNeeds });
    expect(dvr({ retention_hours: 8761 })).toEqual({ 'dvr.retention_hours': TEXT.retention });
    expect(dvr({ retention_hours: 8760, max_size_mb: 104857600 })).toEqual({});
  });

  it('thumbnail height 181 and 722 fail, 0 and 720 pass', () => {
    const th = (t: Record<string, number>) => validate({ ...one, thumbnail: t }, ctx(one));
    expect(th({ height: 181 })).toEqual({ 'thumbnail.height': TEXT.height });
    expect(th({ height: 722 })).toEqual({ 'thumbnail.height': TEXT.height });
    expect(th({ height: 0 })).toEqual({});
    expect(th({ height: 720, interval_sec: 3600, quality: 100 })).toEqual({});
    expect(th({ interval_sec: 3601, quality: 101 })).toEqual({
      'thumbnail.interval_sec': TEXT.interval,
      'thumbnail.quality': TEXT.quality,
    });
  });

  it('pids 8191 passes, 8192 and a repeat fail, 33 PIDs fail', () => {
    const v = (pids: number[]) => validate(ins({ pids }), ctx(one));
    expect(v([0, 8191])).toEqual({});
    expect(v([8192])).toEqual({ 'inputs.0.pids': TEXT.pids });
    expect(v([256, 256])).toEqual({ 'inputs.0.pids': pidRepeat(256) });
    expect(v(Array.from({ length: 33 }, (_, i) => i))).toEqual({ 'inputs.0.pids': TEXT.pidsMany });
  });

  it('program 65536 fails', () => {
    expect(validate(ins({ program: 65536 }), ctx(one))).toEqual({ 'inputs.0.program': TEXT.program });
    expect(validate(ins({ program: 65535 }), ctx(one))).toEqual({});
  });

  it('a header name with a space fails; a 65-byte name fails; a value with a trailing space fails; "Bearer xxxxx" fails; "xxxxx" alone passes when stored', () => {
    // A name that is not a token is never quoted back: its error is the list's.
    expect(hdr({ 'X Api': 'v' })).toEqual({ 'inputs.0.headers': TEXT.headerToken });
    expect(hdr({ [`X${'a'.repeat(64)}`]: 'v' })).toEqual({ 'inputs.0.headers': TEXT.headerLong });
    expect(hdr({ 'X-Api': 'v ' })).toEqual({ 'inputs.0.headers.X-Api': TEXT.valueBlank });
    expect(hdr({ 'X-Api': 'Bearer xxxxx' })).toEqual({ 'inputs.0.headers.X-Api': TEXT.valueMaskWord });
    expect(hdr({ 'X-Api': 'é' })).toEqual({ 'inputs.0.headers.X-Api': TEXT.valueBytes });
    expect(hdr({ 'X-Api': '' })).toEqual({ 'inputs.0.headers.X-Api': TEXT.valueEmpty });
    expect(hdr({ 'X-Api': 'xxxxx' })).toEqual({});
    expect(hdr({ 'X-Api': 'xxxxx' }, ins({ headers: { 'X-Other': 'xxxxx' } }))).toEqual({
      'inputs.0.headers.X-Api': TEXT.maskName,
    });
    expect(
      hdr({ 'X-Api': 'xxxxx' }, { name: 'a', inputs: [{ url: 'http://h/b', headers: { 'X-Api': 'xxxxx' } }] }),
    ).toEqual({
      'inputs.0.headers.X-Api': TEXT.maskUrl,
    });
    expect(hdr({ 'X-Api': 'v', 'x-api': 'w' })).toEqual({ 'inputs.0.headers.x-api': headerRepeat('x-api') });
  });

  it('a 17th header fails', () => {
    const h = Object.fromEntries(Array.from({ length: 17 }, (_, i) => [`X-${i}`, 'v']));
    expect(hdr(h)).toEqual({ 'inputs.0.headers': TEXT.headersMany });
    expect(hdr(Object.fromEntries(Object.entries(h).slice(0, 16)))).toEqual({});
  });

  it('a push repeat fails; a 9th push fails', () => {
    const p = (urls: string[]) => validate({ ...one, outputs: { push: urls.map((url) => ({ url })) } }, ctx(one));
    expect(p(['rtmp://h/live/k1', 'rtmp://h/live/k1'])).toEqual({ 'outputs.push.1.url': TEXT.pushRepeat });
    expect(p(['rtmp://h/live/k1', ''])).toEqual({ 'outputs.push.1.url': TEXT.push });
    expect(p(Array.from({ length: 9 }, (_, i) => `rtmp://h/live/k${i}`))).toEqual({ 'outputs.push': TEXT.pushMany });
  });

  it('two pushes that redact the same both pass', () => {
    const u = 'rtmp://h/live/abxxxxx';
    const doc: Stream = { ...one, outputs: { push: [{ url: u }, { url: u }] } };
    expect(validate(doc, ctx(doc))).toEqual({});
  });
});

describe('warnings', () => {
  it('removing one of two pushes that show the same masked URL warns on the other, and the save is not blocked', () => {
    const u = 'rtmp://h/live/abxxxxx';
    const before: Stream = { ...one, outputs: { push: [{ url: u }, { url: u }] } };
    const doc: Stream = { ...one, outputs: { push: [{ url: u }] } };
    expect(validate(doc, ctx(before))).toEqual({});
    expect(warnings(doc, ctx(before))).toEqual({
      'outputs.push.0.url':
        "This URL showed 2 times when loaded, so the server can't tell whose key this one keeps, and refuses it: type its key again.",
    });
    // An older server knows no names, and is warned of as an input is.
    expect(warnings(doc, { ...ctx(before), v201: false })).toEqual({
      'outputs.push.0.url':
        "This URL showed 2 times when loaded. If they were different keys, the server can't tell which one this is and refuses it: type this one's key again.",
    });
  });

  it('two inputs that show the same masked URL get the order warning, and the save is not blocked', () => {
    const u = 'rtmp://h/live/abxxxxx';
    const doc: Stream = { name: 'a', inputs: [{ url: u }, { url: u }] };
    expect(validate(doc, ctx(doc))).toEqual({});
    const w = warnings(doc, ctx(doc));
    expect(w['inputs.0.url']).toMatch(
      /^Input 2 shows the same URL\. The server gives their stored secrets back in order/,
    );
    expect(w['inputs.1.url']).toMatch(/^Input 1 shows the same URL/);
  });

  it('removing one of two inputs that show the same masked URL gives the other the count warning, and the save is not blocked', () => {
    const u = 'rtmp://h/live/abxxxxx';
    const stored: Stream = { name: 'a', inputs: [{ url: u }, { url: u }] };
    const doc: Stream = { name: 'a', inputs: [{ url: u }] };
    expect(validate(doc, ctx(stored))).toEqual({});
    expect(warnings(doc, ctx(stored))).toEqual({
      'inputs.0.url':
        "This URL showed 2 times when loaded. If they were different secrets, the server can't tell which one this is and refuses it: type this one's secret again.",
    });
  });

  it('maskCountWarnings words a key for pushes, and ignores URLs without the mask', () => {
    const w = maskCountWarnings(
      ['rtmp://h/a/abxxxxx', 'http://x', 'http://x'],
      ['rtmp://h/a/abxxxxx', 'rtmp://h/a/abxxxxx'],
      {
        row: (i) => `Push ${i + 1}`,
        secret: 'key',
      },
    );
    expect(Object.keys(w)).toEqual(['0']);
    expect(w[0]).toContain('different keys');
  });
});

describe('validate: the ladder, the audio and the watermark (Task 8d)', () => {
  type Rung = NonNullable<NonNullable<Stream['transcode']>['renditions']>[number];
  const enc = (o: Partial<Rung> = {}): Rung => ({ label: 'hd', height: 720, bitrate_kbps: 2500, ...o });
  const lad = (renditions: Rung[], more: NonNullable<Stream['transcode']> = {}): Stream => ({
    ...one,
    transcode: { renditions, ...more },
  });
  const R = 'transcode.renditions';

  const old = { ...ctx(one), v201: false };

  it('height 4322 and an odd height fail; 4320 passes', () => {
    expect(validate(lad([enc({ height: 4322 })]), ctx(one))).toEqual({ [`${R}.0.height`]: TEXT.rungHeight });
    expect(validate(lad([enc({ height: 721 })]), ctx(one))).toEqual({ [`${R}.0.height`]: TEXT.rungHeight });
    expect(validate(lad([enc({ height: 4320 })]), ctx(one))).toEqual({});
  });

  it('bitrate 0 fails for an encode, not for a copy', () => {
    expect(validate(lad([enc({ bitrate_kbps: undefined })]), ctx(one))).toEqual({
      [`${R}.0.bitrate_kbps`]: TEXT.rungBitrate,
    });
    expect(validate(lad([{ label: 'src', copy: true }]), ctx(one))).toEqual({});
  });

  it('a copy rung that sets anything but its label fails on its row', () => {
    expect(validate(lad([{ label: 'src', copy: true, height: 720 }]), ctx(one))).toEqual({
      [`${R}.0`]: TEXT.copyOnly,
    });
  });

  it('a peak below 0 fails; an encoder other than x264 or nvenc fails on an older server', () => {
    expect(validate(lad([enc({ max_bitrate_kbps: -1 })]), ctx(one))).toEqual({
      [`${R}.0.max_bitrate_kbps`]: TEXT.zeroOrMore,
    });
    expect(validate(lad([enc({ encoder: 'qsv' as 'x264' })]), old)).toEqual({
      [`${R}.0.encoder`]: TEXT.encoder,
    });
  });

  it('no_fallback without nvenc fails', () => {
    expect(validate(lad([enc({ no_fallback: true })]), ctx(one))).toEqual({ [`${R}.0.no_fallback`]: TEXT.noFallback });
    expect(validate(lad([enc({ no_fallback: true, encoder: 'nvenc' })]), ctx(one))).toEqual({});
  });

  it('a repeated label fails; two empty labels each fail the name rule', () => {
    expect(validate(lad([enc(), enc()]), ctx(one))).toEqual({ [`${R}.1.label`]: labelRepeat('hd') });
    expect(validate(lad([enc({ label: '' }), enc({ label: '' })]), ctx(one))).toEqual({
      [`${R}.0.label`]: TEXT.rungLabel,
      [`${R}.1.label`]: TEXT.rungLabel,
    });
    expect(validate(lad([enc({ label: 'bad label' })]), ctx(one))).toEqual({ [`${R}.0.label`]: TEXT.rungLabel });
  });

  it('a 9th rung fails with "At most 8 renditions."', () => {
    const nine = Array.from({ length: 9 }, (_, i) => enc({ label: `r${i}` }));
    expect(validate(lad(nine), ctx(one))[R]).toBe('At most 8 renditions.');
    expect(validate(lad(nine.slice(0, 8)), ctx(one))).toEqual({});
  });

  it('an audio unit with Copy off and no rung fails; copy passes', () => {
    expect(validate({ ...one, transcode: { audio: { bitrate_kbps: 96 } } }, ctx(one))).toEqual({
      'transcode.audio': TEXT.audioNoLadder,
    });
    expect(validate({ ...one, transcode: { renditions: [], audio: {} } }, ctx(one))).toEqual({
      'transcode.audio': TEXT.audioNoLadder,
    });
    expect(validate({ ...one, transcode: { audio: { copy: true } } }, ctx(one))).toEqual({});
  });

  it('no ladder and no audio unit passes', () => {
    expect(validate(one, ctx(one))).toEqual({});
    expect(validate({ ...one, transcode: { renditions: [] } }, ctx(one))).toEqual({});
  });

  it('encoded audio with an inherited ladder passes', () => {
    const raw: Stream = { ...one, template: 't' };
    const resolved: Stream = { ...raw, transcode: { renditions: [enc()] } };
    expect(validate({ ...raw, transcode: { audio: { bitrate_kbps: 96 } } }, ctx(raw, resolved))).toEqual({});
  });

  it('Reset an own renditions: [] to the template: the watermark and encoded audio pass', () => {
    const raw: Stream = { ...one, template: 't', transcode: { renditions: [] } };
    const doc: Stream = { ...one, template: 't', transcode: { audio: { bitrate_kbps: 96 }, watermark: { text: 'x' } } };
    expect(validate(doc, ctx(raw, raw))).toEqual({});
  });

  it('a watermark with both text and image fails; with neither and a position fails', () => {
    expect(validate(lad([enc()], { watermark: { text: 'x', image: 'logo.png' } }), ctx(one))).toEqual({
      'transcode.watermark': TEXT.wmBoth,
    });
    expect(validate(lad([enc()], { watermark: { position: 'br' } }), ctx(one))).toEqual({
      'transcode.watermark': TEXT.wmNeither,
    });
    expect(validate(lad([enc()], { watermark: {} }), ctx(one))).toEqual({});
  });

  it('an image name outside the asset rule fails; a font without text fails; a bad font name fails; a bad position fails', () => {
    const wm = (watermark: NonNullable<NonNullable<Stream['transcode']>['watermark']>) =>
      validate(lad([enc()], { watermark }), ctx(one));
    expect(wm({ image: 'Logo.gif' })).toEqual({ 'transcode.watermark.image': TEXT.wmImageName });
    expect(wm({ image: 'logo.png', font: 'a.ttf' })).toEqual({ 'transcode.watermark.font': TEXT.fontNeedsText });
    expect(wm({ text: 'x', font: 'a.woff' })).toEqual({ 'transcode.watermark.font': TEXT.fontName });
    expect(wm({ text: 'x', position: 'mid' as 'c' })).toEqual({ 'transcode.watermark.position': TEXT.position });
    expect(wm({ text: 'x', font: 'dejavu-mono.ttf', position: 'c' })).toEqual({});
  });

  it('a watermark with no rung fails', () => {
    expect(validate({ ...one, transcode: { watermark: { text: 'x' } } }, ctx(one))).toEqual({
      'transcode.watermark': TEXT.wmNoLadder,
    });
  });

  it('a watermark on a stream that inherits its ladder passes', () => {
    const raw: Stream = { ...one, template: 't' };
    const resolved: Stream = { ...raw, transcode: { renditions: [enc()] } };
    expect(validate({ ...raw, transcode: { watermark: { text: 'x' } } }, ctx(raw, resolved))).toEqual({});
  });

  it(`own renditions: [] under a template with encoded audio fails with "The template's audio is encoded: turn Copy the source's audio on."; with audio copy written passes`, () => {
    const raw: Stream = { ...one, template: 't' };
    const resolved: Stream = { ...raw, transcode: { renditions: [enc()], audio: { bitrate_kbps: 96 } } };
    expect(validate({ ...raw, transcode: { renditions: [] } }, ctx(raw, resolved))).toEqual({
      'transcode.audio': "The template's audio is encoded: turn Copy the source's audio on.",
    });
    expect(validate({ ...raw, transcode: { renditions: [], audio: { copy: true } } }, ctx(raw, resolved))).toEqual({});
  });

  it(`own renditions: [] under a template whose watermark draws fails with "The template's watermark draws: choose Off."; Off (writes {}) passes`, () => {
    const raw: Stream = { ...one, template: 't' };
    const resolved: Stream = { ...raw, transcode: { renditions: [enc()], watermark: { text: 'x' } } };
    expect(validate({ ...raw, transcode: { renditions: [] } }, ctx(raw, resolved))).toEqual({
      'transcode.watermark': "The template's watermark draws: choose Off.",
    });
    expect(validate({ ...raw, transcode: { renditions: [], watermark: {} } }, ctx(raw, resolved))).toEqual({});
  });

  it('a watermark with a copy rung fails', () => {
    expect(validate(lad([enc(), { label: 'src', copy: true }], { watermark: { text: 'x' } }), ctx(one))).toEqual({
      'transcode.watermark': "src copies the source's video and can't carry a watermark.",
    });
  });

  it('text size 51 fails, image size 100 passes, opacity 101 fails', () => {
    const wm = (watermark: NonNullable<NonNullable<Stream['transcode']>['watermark']>) =>
      validate(lad([enc()], { watermark }), ctx(one));
    expect(wm({ text: 'x', size_pct: 51 })).toEqual({ 'transcode.watermark.size_pct': TEXT.sizeText });
    expect(wm({ text: 'x', size_pct: 50 })).toEqual({});
    expect(wm({ image: 'logo.png', size_pct: 100 })).toEqual({});
    expect(wm({ image: 'logo.png', size_pct: 101 })).toEqual({ 'transcode.watermark.size_pct': TEXT.sizeImage });
    expect(wm({ text: 'x', opacity_pct: 101 })).toEqual({ 'transcode.watermark.opacity_pct': TEXT.opacity });
  });

  it('an older server: an NVENC preset p8 fails; p7 and empty pass; an unknown x264 preset warns and passes; veryfast and placebo neither warn nor fail', () => {
    const nv = (preset: string) => lad([enc({ encoder: 'nvenc', preset })]);
    expect(validate(nv('p8'), old)).toEqual({ [`${R}.0.preset`]: TEXT.nvencPreset });
    expect(validate(nv('p7'), old)).toEqual({});
    expect(validate(nv(''), old)).toEqual({});
    const x = lad([enc({ preset: 'speedy' })]);
    expect(validate(x, old)).toEqual({});
    expect(warnings(x, old)).toEqual({ [`${R}.0.preset`]: TEXT.x264Preset });
    const vf = lad([enc({ encoder: 'x264', preset: 'veryfast' })]);
    expect(validate(vf, old)).toEqual({});
    expect(warnings(vf, old)).toEqual({});
    expect(warnings(lad([enc({ preset: 'placebo' })]), old)).toEqual({});
  });

  it('an older server: b_frames 4 fails; -1 and 3 pass', () => {
    expect(validate(lad([enc({ b_frames: 4 })]), old)).toEqual({ [`${R}.0.b_frames`]: TEXT.bframes });
    expect(validate(lad([enc({ b_frames: -2 })]), old)).toEqual({ [`${R}.0.b_frames`]: TEXT.bframes });
    expect(validate(lad([enc({ b_frames: -1 })]), old)).toEqual({});
    expect(validate(lad([enc({ b_frames: 3 })]), old)).toEqual({});
  });

  /** The one error of a rung, on its key; none when it passes. */
  const rungErr = (o: Partial<Rung>, key?: string, text?: string) =>
    expect(validate(lad([enc(o)]), ctx(one)), JSON.stringify(o)).toEqual(
      key === undefined ? {} : { [`${R}.0.${key}`]: text },
    );
  const X26X = 'ultrafast, superfast, veryfast, faster, fast, medium, slow, slower, veryslow, placebo';

  it('codec: h264, h265 and av1', () => {
    for (const codec of ['', 'h264', 'h265', 'av1'] as const) rungErr({ codec });
    rungErr({ codec: 'vp9' as 'av1' }, 'codec', 'Choose H.264, H.265 or AV1.');
  });

  it("encoder: the codec's software encoder or NVENC", () => {
    rungErr({ encoder: 'x264' });
    rungErr({ codec: 'h265', encoder: 'x265' });
    rungErr({ codec: 'av1', encoder: 'svtav1' });
    rungErr({ codec: 'av1', encoder: 'nvenc' });
    rungErr({ encoder: 'x265' }, 'encoder', 'H.264 encodes with x264 or NVENC.');
    // The preset is not judged for an encoder the codec can't run.
    rungErr({ codec: 'h265', encoder: 'x264', preset: 'p9' }, 'encoder', 'H.265 (HEVC) encodes with x265 or NVENC.');
    rungErr({ codec: 'av1', encoder: 'x264' }, 'encoder', 'AV1 encodes with SVT-AV1 or NVENC.');
  });

  it("preset: the encoder's own", () => {
    rungErr({ preset: 'fast' });
    rungErr({ codec: 'av1', preset: '13' });
    rungErr({ codec: 'h265', encoder: 'nvenc', preset: 'p7' });
    rungErr({ preset: 'placebo' });
    rungErr({ codec: 'h265', preset: 'placebo' });
    rungErr({ preset: 'speedy' }, 'preset', `x264 takes these presets: ${X26X}.`);
    rungErr({ codec: 'h265', preset: 'p4' }, 'preset', `x265 takes these presets: ${X26X}.`);
    rungErr(
      { codec: 'av1', preset: 'fast' },
      'preset',
      'SVT-AV1 takes these presets: 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13.',
    );
    rungErr({ encoder: 'nvenc', preset: 'p8' }, 'preset', 'NVENC takes these presets: p1, p2, p3, p4, p5, p6, p7.');
    // It is refused, not warned of.
    expect(warnings(lad([enc({ preset: 'speedy' })]), ctx(one))).toEqual({});
  });

  it("profile: the codec's own", () => {
    rungErr({ profile: 'baseline' });
    rungErr({ codec: 'h265', profile: 'main10' });
    rungErr({ profile: 'main10' }, 'profile', 'H.264 takes the profiles high, main, baseline.');
    rungErr({ codec: 'h265', profile: 'high' }, 'profile', 'H.265 (HEVC) takes the profiles main, main10.');
  });

  it("level: the codec's own, and none for AV1", () => {
    rungErr({ level: '4.2' });
    rungErr({ codec: 'h265', level: '6.2' });
    rungErr({ level: '6.0' }, 'level', 'H.264 takes the levels 3.0, 3.1, 3.2, 4.0, 4.1, 4.2, 5.0, 5.1, 5.2.');
    rungErr({ codec: 'av1', level: '5.0' }, 'level', 'AV1 takes no level.');
  });

  it("width and height: even, from the codec's smallest side to 7680 and 4320; 0 is a side left out", () => {
    rungErr({ width: 7680, height: 4320 });
    rungErr({ width: 2, height: 2 });
    rungErr({ width: 0 });
    rungErr({ width: 1280, height: 0 });
    for (const width of [7682, 1281, -2]) rungErr({ width }, 'width', 'An even whole number from 2 to 7680.');
    rungErr({ codec: 'h265', width: 62 }, 'width', 'An even whole number from 64 to 7680.');
    rungErr({ codec: 'av1', height: 62 }, 'height', 'An even whole number from 64 to 4320.');
    rungErr({ height: 4322 }, 'height', 'An even whole number from 2 to 4320.');
  });

  it('at least one side', () => {
    rungErr({ height: undefined, width: 1280 });
    rungErr({ height: undefined }, 'height', 'Set a height, a width, or both.');
    rungErr({ height: 0, width: 0 }, 'height', 'Set a height, a width, or both.');
  });

  it('resize_mode only with both sides', () => {
    rungErr({ width: 1280, resize_mode: 'crop' });
    rungErr({ resize_mode: 'pad' }, 'resize_mode', 'Choose how it fits only when both width and height are set.');
  });

  it('framerate: a rate the server takes, from 1 to 120', () => {
    for (const framerate of ['', '25', '30000/1001', '23.976', '29.97', '59.94', '120']) rungErr({ framerate });
    for (const framerate of ['0', '30.5', '1/0', 'abc', ' 25'])
      rungErr(
        { framerate },
        'framerate',
        'A whole number from 1 to 120, N/D such as 30000/1001, or 23.976, 29.97 or 59.94.',
      );
    for (const framerate of ['121', '1/2']) rungErr({ framerate }, 'framerate', 'From 1 to 120 frames a second.');
  });

  it('b_frames: -1 to 3; none for baseline and AV1', () => {
    for (const b_frames of [-1, 0, 3]) rungErr({ b_frames });
    for (const b_frames of [-2, 4]) rungErr({ b_frames }, 'b_frames', '-1 to 3.');
    for (const b_frames of [-1, 0]) rungErr({ b_frames, profile: 'baseline' });
    rungErr(
      { b_frames: 2, profile: 'baseline' },
      'b_frames',
      'Baseline has no B-frames: choose None or another profile.',
    );
    for (const b_frames of [-1, 0]) rungErr({ codec: 'av1', b_frames });
    for (const b_frames of [-2, 2])
      rungErr({ codec: 'av1', b_frames }, 'b_frames', 'AV1 takes no B-frames: clear the field.');
  });

  it('bitrate: AV1 takes at most 100000 kbit/s; the others and the peak have no maximum', () => {
    rungErr({ codec: 'av1', bitrate_kbps: 100000, max_bitrate_kbps: 200000 });
    rungErr({ codec: 'av1', bitrate_kbps: 100001 }, 'bitrate_kbps', 'AV1 takes at most 100000 kbit/s.');
    rungErr({ codec: 'av1', bitrate_kbps: 0 }, 'bitrate_kbps', 'A whole number above 0.');
    for (const codec of ['h264', 'h265'] as const) rungErr({ codec, bitrate_kbps: 100001 });
  });

  it('a v2.0.0 ladder (height and bitrate only) passes as before, and an older server still needs the height', () => {
    const ladder = lad([enc(), enc({ label: 'sd', height: 480, encoder: 'x264' }), { label: 'src', copy: true }]);
    for (const c of [ctx(one), old]) expect(validate(ladder, c)).toEqual({});
    expect(validate(lad([enc({ height: undefined })]), old)).toEqual({ [`${R}.0.height`]: TEXT.rungHeight });
  });

  const V = 'transcode.video';

  it('video: an interval that is not 0 to 10 fails; 0, 1 and 10 pass', () => {
    for (const n of [0, 1, 10])
      expect(validate(lad([enc()], { video: { keyframe_interval_sec: n } }), ctx(one)), String(n)).toEqual({});
    for (const n of [-1, 11, 2.5])
      expect(validate(lad([enc()], { video: { keyframe_interval_sec: n } }), ctx(one)), String(n)).toEqual({
        [`${V}.keyframe_interval_sec`]: 'A whole number of seconds from 0 to 10 (0 follows the source).',
      });
  });

  it('video: an interval with a copy rung fails, own or inherited; 0 passes', () => {
    const text = "A copy rendition keeps the source's keys: remove it, or set 0.";
    const copy = [enc(), { label: 'src', copy: true }];
    expect(validate(lad(copy, { video: { keyframe_interval_sec: 2 } }), ctx(one))).toEqual({
      [`${V}.keyframe_interval_sec`]: text,
    });
    expect(validate(lad(copy, { video: { keyframe_interval_sec: 0, deinterlace: 'auto' } }), ctx(one))).toEqual({});
    const raw: Stream = { ...one, template: 't' };
    const res: Stream = { ...raw, transcode: { renditions: [enc()], video: { keyframe_interval_sec: 2 } } };
    expect(validate({ ...raw, transcode: { renditions: copy } }, ctx(raw, res))).toEqual({
      [`${V}.keyframe_interval_sec`]: text,
    });
    // The copy rung inherited, the interval the stream's own.
    const resCopy: Stream = { ...raw, transcode: { renditions: copy } };
    expect(validate({ ...raw, transcode: { video: { keyframe_interval_sec: 2 } } }, ctx(raw, resCopy))).toEqual({
      [`${V}.keyframe_interval_sec`]: text,
    });
  });

  it('video without a ladder fails, own or inherited; at its off value it passes', () => {
    const text = 'Video settings need a ladder: add a rendition, or turn them off.';
    expect(validate({ ...one, transcode: { video: { deinterlace: 'auto' } } }, ctx(one))).toEqual({ [V]: text });
    expect(validate({ ...one, transcode: { video: { deinterlace: 'progressive' } } }, ctx(one))).toEqual({});
    const raw: Stream = { ...one, template: 't' };
    const res: Stream = { ...raw, transcode: { renditions: [enc()], video: { keyframe_interval_sec: 2 } } };
    expect(validate({ ...raw, transcode: { renditions: [] } }, ctx(raw, res))).toEqual({ [V]: text });
    expect(validate({ ...raw, transcode: { renditions: [], video: {} } }, ctx(raw, res))).toEqual({});
    // An unknown ladder is left to the server.
    const isNew: Stream = { ...one, template: 't', transcode: { video: { deinterlace: 'auto' } } };
    expect(validate(isNew, ctx({}, undefined, true))).toEqual({});
  });

  it('an older server: the video and carriage checks do not run', () => {
    const doc = lad([enc({ codec: 'av1' })], { video: { keyframe_interval_sec: 99 } });
    expect(validate({ ...doc, outputs: { srt: true } }, old)).toEqual({});
    // AV1's bitrate cap is v2.0.1's too: a hand-typed codec is left to the older server.
    expect(validate(lad([enc({ codec: 'av1', bitrate_kbps: 100001 })]), old)).toEqual({});
  });

  const av1 = (outputs: Stream['outputs']): Stream => ({
    ...lad([enc(), enc({ label: 'av1', codec: 'av1' }), enc({ label: 'av1-2', codec: 'av1' })]),
    outputs,
  });

  it("an AV1 rung with HTTP-TS and SRT on fails on the rung's codec, naming HTTP-TS and SRT", () => {
    expect(validate(av1({ srt: true, httpts: true, hls: true }), ctx(one))).toEqual({
      [`${R}.1.codec`]: 'AV1 cannot go out on HTTP-TS, SRT: turn those outputs off, or choose H.264 or H.265.',
    });
    expect(validate(av1({ rtsp: true }), ctx(one))).toEqual({
      [`${R}.1.codec`]: 'AV1 cannot go out on RTSP: turn those outputs off, or choose H.264 or H.265.',
    });
  });

  it('AV1 with only HLS and DASH passes, and so does H.265 on every output', () => {
    expect(validate(av1({ hls: true, dash: true, rtmp: true }), ctx(one))).toEqual({});
    const all = { hls: true, dash: true, httpts: true, rtmp: true, rtsp: true, srt: true };
    expect(validate({ ...lad([enc({ codec: 'h265' })]), outputs: all }, ctx(one))).toEqual({});
  });

  it('an inherited AV1 ladder with own outputs that add SRT fails on the SRT output', () => {
    const raw: Stream = { ...one, template: 't' };
    const res: Stream = { ...raw, transcode: { renditions: [enc({ codec: 'av1' })] }, outputs: { hls: true } };
    expect(validate({ ...raw, outputs: { hls: true, srt: true, rtsp: true } }, ctx(raw, res))).toEqual({
      'outputs.srt': 'AV1 cannot go out on SRT, RTSP: turn those outputs off, or choose H.264 or H.265.',
    });
  });

  it('text of 257 bytes fails; "%Q" fails; a lone "%" at the end fails; a tab fails; "%H:%M %%" passes', () => {
    const t = (text: string) => validate(lad([enc()], { watermark: { text } }), ctx(one));
    expect(t('é'.repeat(128))).toEqual({}); // 256 bytes
    expect(t(`${'é'.repeat(128)}x`)).toEqual({ 'transcode.watermark.text': TEXT.textLong });
    expect(t('at %Q')).toEqual({ 'transcode.watermark.text': TEXT.textPercent });
    expect(t('100%')).toEqual({ 'transcode.watermark.text': TEXT.textPercent });
    expect(t('a\tb')).toEqual({ 'transcode.watermark.text': TEXT.textControl });
    expect(t('%H:%M %%')).toEqual({});
  });

  it('time zone Local fails; an unknown zone passes with a warning', () => {
    const tz = (time_zone: string) => lad([enc()], { watermark: { text: '%H', time_zone } });
    expect(validate(tz('Local'), ctx(one))).toEqual({ 'transcode.watermark.time_zone': TEXT.tzLocal });
    expect(validate(tz('Mars/Olympus'), ctx(one))).toEqual({});
    expect(warnings(tz('Mars/Olympus'), ctx(one))).toEqual({ 'transcode.watermark.time_zone': TEXT.tzUnknown });
    expect(warnings(tz('Asia/Ho_Chi_Minh'), ctx(one))).toEqual({});
    expect(warnings(tz('UTC'), ctx(one))).toEqual({});
  });

  it('8 channels passes with no warning; a stored 3 channels saves with the warning "The transcoder can encode 1, 2, 6 or 8 channels."', () => {
    const ch = (channels: number) => lad([enc()], { audio: { channels } });
    expect(validate(ch(8), ctx(one))).toEqual({});
    expect(warnings(ch(8), ctx(one))).toEqual({});
    expect(validate(ch(3), ctx(one))).toEqual({});
    expect(warnings(ch(3), ctx(one))).toEqual({
      'transcode.audio.channels': 'The transcoder can encode 1, 2, 6 or 8 channels.',
    });
    expect(validate(lad([enc()], { audio: { sample_rate: -1 } }), ctx(one))).toEqual({
      'transcode.audio.sample_rate': TEXT.zeroOrMore,
    });
  });

  it('an image or a font the asset list lacks is a warning, never a block; with no list, nothing is said', () => {
    const doc = lad([enc()], { watermark: { image: 'logo.png' } });
    const withList: CheckContext = { ...ctx(one), assets: new Set(['other.png']) };
    expect(validate(doc, withList)).toEqual({});
    expect(warnings(doc, withList)).toEqual({ 'transcode.watermark.image': notInAssets('logo.png') });
    expect(warnings(doc, { ...ctx(one), assets: new Set(['logo.png']) })).toEqual({});
    expect(warnings(doc, ctx(one))).toEqual({});
    const font = lad([enc()], { watermark: { text: 'x', font: 'a.ttf' } });
    expect(warnings(font, withList)).toEqual({ 'transcode.watermark.font': notInAssets('a.ttf') });
  });

  it('new stream with a template: no ladder check on the client', () => {
    const doc: Stream = {
      name: 'n',
      template: 't',
      transcode: { audio: { bitrate_kbps: 96 }, watermark: { text: 'x' } },
    };
    expect(validate(doc, { isNew: true, base: {}, resolved: undefined })).toEqual({});
  });
});
