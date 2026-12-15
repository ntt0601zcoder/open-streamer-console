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

  it('a peak below 0 fails; an encoder other than x264 or nvenc fails', () => {
    expect(validate(lad([enc({ max_bitrate_kbps: -1 })]), ctx(one))).toEqual({
      [`${R}.0.max_bitrate_kbps`]: TEXT.zeroOrMore,
    });
    expect(validate(lad([enc({ encoder: 'qsv' as 'x264' })]), ctx(one))).toEqual({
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

  it('an NVENC preset p8 fails; p7 and empty pass; an x264 preset outside X264_PRESETS warns and passes; veryfast neither warns nor fails', () => {
    const nv = (preset: string) => lad([enc({ encoder: 'nvenc', preset })]);
    expect(validate(nv('p8'), ctx(one))).toEqual({ [`${R}.0.preset`]: TEXT.nvencPreset });
    expect(validate(nv('p7'), ctx(one))).toEqual({});
    expect(validate(nv(''), ctx(one))).toEqual({});
    const x = lad([enc({ preset: 'speedy' })]);
    expect(validate(x, ctx(one))).toEqual({});
    expect(warnings(x, ctx(one))).toEqual({ [`${R}.0.preset`]: TEXT.x264Preset });
    const vf = lad([enc({ encoder: 'x264', preset: 'veryfast' })]);
    expect(validate(vf, ctx(one))).toEqual({});
    expect(warnings(vf, ctx(one))).toEqual({});
  });

  it('b_frames 4 fails; -1 and 3 pass', () => {
    expect(validate(lad([enc({ b_frames: 4 })]), ctx(one))).toEqual({ [`${R}.0.b_frames`]: TEXT.bframes });
    expect(validate(lad([enc({ b_frames: -2 })]), ctx(one))).toEqual({ [`${R}.0.b_frames`]: TEXT.bframes });
    expect(validate(lad([enc({ b_frames: -1 })]), ctx(one))).toEqual({});
    expect(validate(lad([enc({ b_frames: 3 })]), ctx(one))).toEqual({});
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
