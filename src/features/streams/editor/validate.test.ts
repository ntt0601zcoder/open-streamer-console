import { describe, expect, it } from 'vitest';
import type { Stream } from '../../../api/queries';
import { NAME_RULE } from '../actions';
import type { CheckContext } from './effective';
import { headerRepeat, maskCountWarnings, pidRepeat, TEXT, validate, warnings } from './validate';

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
