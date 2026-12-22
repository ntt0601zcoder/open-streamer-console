import { describe, expect, it } from 'vitest';
import type { Stream } from '../../../api/queries';
import { effectiveUnit, storedHeader, storedInputUrls, storedPassphrase, storedPushes } from './effective';

const RAW: Stream = { name: 'a', template: 't', inputs: [{ url: 'own' }] };
const RES: Stream = { ...RAW, layout: ['video'], outputs: { hls: true } };
const ctx = { isNew: false, base: RAW, resolved: RES };

describe('effectiveUnit', () => {
  it("an own unit is the draft's; no template is absent; an inherited unit is resolved's", () => {
    expect(effectiveUnit({ ...RAW, dvr: { retention_hours: 2 } }, ctx, 'dvr')).toEqual({
      known: true,
      value: { retention_hours: 2 },
    });
    expect(effectiveUnit({ name: 'a' }, { ...ctx, base: { name: 'a' } }, 'outputs')).toEqual({
      known: true,
      value: undefined,
    });
    expect(effectiveUnit(RAW, ctx, 'layout')).toEqual({ known: true, value: ['video'] });
  });

  it('a new stream with a template is unknown; a changed template is unknown', () => {
    expect(
      effectiveUnit({ name: 'n', template: 't' }, { isNew: true, base: {}, resolved: undefined }, 'outputs'),
    ).toEqual({
      known: false,
    });
    expect(effectiveUnit({ ...RAW, template: 'u' }, ctx, 'outputs')).toEqual({ known: false });
  });

  it('a unit the base writes and the draft resets is unknown', () => {
    expect(effectiveUnit({ name: 'a', template: 't' }, ctx, 'inputs')).toEqual({ known: false });
  });

  it("a unit the base inherits and the draft leaves alone is resolved's", () => {
    expect(effectiveUnit(RAW, ctx, 'outputs')).toEqual({ known: true, value: { hls: true } });
    expect(storedInputUrls(ctx)).toEqual(['own']);
    expect(storedInputUrls({ isNew: true, base: {}, resolved: undefined })).toEqual([]);
  });
});

describe('stored secrets', () => {
  const res: Stream = {
    name: 'a',
    template: 't',
    inputs: [{ url: 'http://h/a.m3u8', headers: { 'X-Api': 'xxxxx' } }, { url: 'http://h/b.m3u8' }],
    outputs: { srt: true, srt_passphrase: 'xxxxx', push: [{ url: 'rtmp://p/live/abxxxxx' }] },
  };
  const c = { isNew: false, base: { name: 'a', template: 't' }, resolved: res };

  it("storedPassphrase reads resolved's outputs", () => {
    expect(storedPassphrase(c)).toBe(true);
    expect(storedPassphrase({ ...c, resolved: { name: 'a' } })).toBe(false);
    expect(storedPassphrase({ isNew: true, base: {}, resolved: undefined })).toBe(false);
    expect(storedPushes(c)).toEqual([{ url: 'rtmp://p/live/abxxxxx' }]);
  });

  it('storedHeader matches the URL as text and the name with its case ignored; another URL or name is not stored', () => {
    expect(storedHeader(c, 'http://h/a.m3u8', 'X-Api')).toBe(true);
    expect(storedHeader(c, 'http://h/a.m3u8', 'x-api')).toBe(true);
    expect(storedHeader(c, 'http://h/b.m3u8', 'X-Api')).toBe(false);
    expect(storedHeader(c, 'http://h/a.m3u8', 'X-Api-Key')).toBe(false);
    expect(storedHeader(c, 'http://h/a.m3u8', '')).toBe(false);
  });
});
