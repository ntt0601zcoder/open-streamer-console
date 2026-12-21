import { describe, expect, it } from 'vitest';
import type { Stream } from '../../api/queries';
import { RAW, RESOLVED } from '../../test/streamServer';
import {
  canonical,
  changedKeys,
  inheritedUnits,
  planSave,
  protectionLost,
  seedUnit,
  setUnit,
  TEMPLATE_FIRST,
  unitValue,
  writtenUnits,
} from './inherit';

describe('inherit (pure)', () => {
  it('inheritedUnits: in resolved, absent in raw, and only with a template', () => {
    expect(inheritedUnits(RAW, RESOLVED)).toEqual(['outputs', 'thumbnail', 'dvr'].sort((a, b) => order(a) - order(b)));
    expect(inheritedUnits({ ...RAW, template: undefined } as Stream, RESOLVED)).toEqual([]);
    // An empty list is no list: inputs [] inherit.
    expect(inheritedUnits({ ...RAW, inputs: [] }, RESOLVED)).toContain('inputs');
  });

  it('the transcode block is three units', () => {
    const raw: Stream = { name: 'a', template: 't', transcode: { audio: { copy: true } } };
    const res: Stream = { ...raw, transcode: { audio: { copy: true }, renditions: [], watermark: {} } };
    expect(inheritedUnits(raw, res)).toEqual(['transcode.renditions', 'transcode.watermark']);
    const seeded = seedUnit(raw, res, 'transcode.renditions');
    expect(seeded.transcode).toEqual({ audio: { copy: true }, renditions: [] });
    expect(setUnit(seeded, 'transcode.audio', undefined).transcode).toEqual({ renditions: [] });
    expect(setUnit({ name: 'a', transcode: { audio: { copy: true } } }, 'transcode.audio', undefined)).toEqual({
      name: 'a',
    });
  });

  it('transcode.video is a transcode unit: inherited, own and off', () => {
    const raw: Stream = { name: 'a', template: 't', transcode: { audio: { copy: true } } };
    const res: Stream = { ...raw, transcode: { audio: { copy: true }, video: { deinterlace: 'auto' } } };
    expect(inheritedUnits(raw, res)).toEqual(['transcode.video']);
    const own = seedUnit(raw, res, 'transcode.video');
    expect(own.transcode).toEqual({ audio: { copy: true }, video: { deinterlace: 'auto' } });
    expect(writtenUnits(raw, own, ['transcode.video'])).toEqual(['transcode.video']);
    // Off is written: it stops the template's.
    const off = setUnit(raw, 'transcode.video', {});
    expect(off.transcode).toEqual({ audio: { copy: true }, video: {} });
    expect(inheritedUnits(off, res)).toEqual([]);
    expect(setUnit(off, 'transcode.video', undefined)).toEqual(raw);
  });

  it('editing an inherited outputs unit seeds it from resolved: play_auth stays true and srt_passphrase is sent as xxxxx', () => {
    const seeded = seedUnit(RAW, RESOLVED, 'outputs');
    expect(seeded.outputs).toEqual({ hls: true, srt: true, play_auth: true, srt_passphrase: 'xxxxx' });
    // A copy: changing the draft leaves resolved alone.
    expect(unitValue(seeded, 'outputs')).not.toBe(RESOLVED.outputs);
  });

  it('the same for dvr and thumbnail', () => {
    expect(seedUnit(RAW, RESOLVED, 'dvr').dvr).toEqual({ retention_hours: 24 });
    expect(seedUnit(RAW, RESOLVED, 'thumbnail').thumbnail).toEqual({ interval_sec: 10 });
  });

  it('writtenUnits lists exactly the units newly written', () => {
    const inh = inheritedUnits(RAW, RESOLVED);
    const after: Stream = { ...RAW, outputs: { hls: true }, dvr: {}, audio_language: 'en' };
    expect(writtenUnits(RAW, after, inh)).toEqual(['dvr', 'outputs']);
    expect(writtenUnits(RAW, RAW, inh)).toEqual([]);
    // A unit raw already wrote is not new.
    expect(writtenUnits(after, { ...after, dvr: { retention_hours: 2 } }, inh)).toEqual([]);
  });

  it('planSave: refusal, template confirm, unit confirm, plain save', () => {
    expect(planSave(RAW, RESOLVED, { ...RAW, template: 'prot', outputs: {} })).toEqual({
      kind: 'refuse',
      message: TEMPLATE_FIRST,
    });
    const t = planSave(RAW, RESOLVED, { ...RAW, template: 'prot' });
    expect(t.kind).toBe('template');
    expect(t.kind === 'template' && t.lines).toEqual([
      'This stream inherits thumbnail, dvr, outputs from cams. After the change they come from prot.',
      'This stream may no longer require a play token, and its SRT passphrase may go.',
    ]);
    expect(planSave(RAW, RESOLVED, { ...RAW, disabled: true })).toEqual({
      kind: 'save',
      doc: { ...RAW, disabled: true },
    });
    const u = planSave(RAW, RESOLVED, { ...RAW, dvr: {} });
    expect(u).toMatchObject({ kind: 'inherit', units: ['dvr'], template: 'cams' });
  });

  it('protectionLost and changedKeys', () => {
    // Every loss is named: both the play token and the passphrase.
    expect(protectionLost(RESOLVED, { ...RAW, outputs: { hls: true } })).toEqual([
      'This stream may no longer require a play token.',
      'Its SRT passphrase will go.',
    ]);
    expect(protectionLost(RESOLVED, { ...RAW, outputs: { play_auth: true } })).toEqual(['Its SRT passphrase will go.']);
    expect(protectionLost(RESOLVED, seedUnit(RAW, RESOLVED, 'outputs'))).toEqual([]);
    expect(changedKeys(RAW, { ...RAW, dvr: {}, inputs: [] })).toEqual(['dvr', 'inputs']);
    expect(canonical({ b: 1, a: { d: 1, c: 2 } })).toBe(canonical({ a: { c: 2, d: 1 }, b: 1 }));
  });
});

// The editor mounts the form and the JSON together: a loaded parallel run needs more than 5 s.
const ORDER = [
  'inputs',
  'layout',
  'audio_language',
  'transcode.renditions',
  'transcode.audio',
  'transcode.watermark',
  'thumbnail',
  'dvr',
  'outputs',
];
function order(u: string): number {
  return ORDER.indexOf(u);
}
