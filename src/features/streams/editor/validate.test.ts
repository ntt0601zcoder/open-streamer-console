import { describe, expect, it } from 'vitest';
import type { Stream } from '../../../api/queries';
import { NAME_RULE } from '../actions';
import type { CheckContext } from './effective';
import { maskCountWarnings, TEXT, validate, warnings } from './validate';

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

describe('warnings', () => {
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
