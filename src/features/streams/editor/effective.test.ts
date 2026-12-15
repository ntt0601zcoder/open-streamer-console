import { describe, expect, it } from 'vitest';
import type { Stream } from '../../../api/queries';
import { effectiveUnit, storedInputUrls } from './effective';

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
