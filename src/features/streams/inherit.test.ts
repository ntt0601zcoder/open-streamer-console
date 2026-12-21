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
  templateLines,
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

  it('unitValue and setUnit treat playback_policy as a top-level string', () => {
    const s: Stream = { name: 'a', template: 't' };
    expect(unitValue(s, 'playback_policy')).toBeUndefined();
    const off = setUnit(s, 'playback_policy', '');
    expect(off).toEqual({ ...s, playback_policy: '' });
    expect(unitValue(off, 'playback_policy')).toBe('');
    expect(setUnit(off, 'playback_policy', 'geo').playback_policy).toBe('geo');
    expect(setUnit(off, 'playback_policy', undefined)).toEqual(s);
  });

  it('inheritedUnits lists playback_policy when the stream leaves it out and the template sets it', () => {
    const s: Stream = { name: 'a', template: 't' };
    const res: Stream = { ...s, playback_policy: 'geo' };
    expect(inheritedUnits(s, res)).toEqual(['playback_policy']);
    // "" is written: the stream turned its template's off.
    expect(inheritedUnits({ ...s, playback_policy: '' }, { ...s, playback_policy: '' })).toEqual([]);
    expect(writtenUnits(s, { ...s, playback_policy: '' }, ['playback_policy'])).toEqual(['playback_policy']);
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

  it("a protection loss: the template's policy turned off", () => {
    const raw: Stream = { name: 'a', template: 't' };
    const res: Stream = { ...raw, playback_policy: 'geo' };
    const LOST = 'Its playback policy geo will no longer apply: anyone may play unless play_auth asks for a token.';
    expect(protectionLost(res, { ...raw, playback_policy: '' })).toEqual([LOST]);
    // The template left with the policy it gave; a policy of the stream's own removed.
    expect(protectionLost(res, { name: 'a' })).toEqual([LOST]);
    expect(protectionLost({ name: 'a', playback_policy: 'geo' }, { name: 'a' })).toEqual([LOST]);
    // Still inherited, or not known (a template of its own may set one): nothing is claimed.
    expect(protectionLost(res, raw)).toEqual([]);
    expect(protectionLost(res, { name: 'a', template: 'u' })).toEqual([]);
    // Only the units asked for.
    expect(
      protectionLost({ ...RESOLVED, playback_policy: 'geo' }, { ...RAW, playback_policy: '' }, ['playback_policy']),
    ).toEqual([LOST]);
    expect(
      protectionLost({ ...RESOLVED, playback_policy: 'geo' }, { ...RAW, playback_policy: '', outputs: {} }, [
        'outputs',
      ]),
    ).toEqual(['This stream may no longer require a play token.', 'Its SRT passphrase will go.']);
  });

  it('a policy of its own left out under a template may no longer apply', () => {
    const own: Stream = { name: 'a', template: 't', playback_policy: 'geo' };
    const MAY = 'Its playback policy geo may no longer apply.';
    expect(protectionLost(own, { name: 'a', template: 't' }, undefined, own)).toEqual([MAY]);
    expect(protectionLost(own, { name: 'a', template: 'u' }, undefined, own)).toEqual([MAY]);
    // Kept, moved or turned off, there is no may; nor for "", nor for an inherited one (templateLines says it).
    expect(protectionLost(own, own, undefined, own)).toEqual([]);
    expect(protectionLost(own, { ...own, playback_policy: 'vip' }, undefined, own)).toEqual([]);
    expect(protectionLost(own, { ...own, playback_policy: '' }, undefined, own)).toEqual([
      'Its playback policy geo will no longer apply: anyone may play unless play_auth asks for a token.',
    ]);
    const off: Stream = { ...own, playback_policy: '' };
    expect(protectionLost(off, { name: 'a', template: 't' }, undefined, off)).toEqual([]);
    const raw: Stream = { name: 'a', template: 't' };
    expect(protectionLost(own, { name: 'a', template: 'u' }, undefined, raw)).toEqual([]);
    // Only the units asked for.
    expect(protectionLost(own, raw, ['outputs'], own)).toEqual([]);
  });

  it('no loss when the stream moves to another policy', () => {
    const raw: Stream = { name: 'a', template: 't' };
    expect(protectionLost({ ...raw, playback_policy: 'geo' }, { ...raw, playback_policy: 'vip' })).toEqual([]);
    expect(protectionLost(raw, { ...raw, playback_policy: '' })).toEqual([]);
  });

  it('a template change names the inherited policy, and that it may go', () => {
    const raw: Stream = { name: 'a', template: 't' };
    const res: Stream = { ...raw, playback_policy: 'geo' };
    expect(templateLines(raw, res, { name: 'a', template: 'u' }, ['playback_policy'])).toEqual([
      'This stream inherits playback_policy from t. After the change they come from u.',
      'Its playback policy geo may no longer apply.',
    ]);
    // With no template it surely goes: protectionLost says so.
    expect(templateLines(raw, res, { name: 'a' }, ['playback_policy'])).toEqual([
      'This stream inherits playback_policy from t. After the change they are off.',
    ]);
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
