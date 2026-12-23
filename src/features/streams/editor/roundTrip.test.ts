import { describe, expect, it } from 'vitest';
import type { Stream } from '../../../api/queries';
import { UNITS } from '../../../lib/x13';
import { docOf, type Schemas, schemas, schemasIn, VARIANTS } from '../../../test/schemaDocs';
import { unitValue } from '../inherit';
import { type Draft, fromDoc, prepare, sameDraft, setUnitDraft, toDoc, unitOf, withNewIds } from './draft';
import type { CheckContext } from './effective';
import { formGaps, specPath, unknownIn } from './fields';
import { changeLines, effectsOf, knownUrls } from './review';
import { copyCarries, TEXT, validate } from './validate';

/**
 * The form builds the PUT body from its fields, so a key it does not know
 * would be dropped at a save. The documents here come from the server's
 * schemas: a key the server gains fails the first two tests until the form
 * has it, and the others show that a form which lacks it keeps it.
 */

/** What a template has of its own: the rest are the units a stream inherits. */
const TEMPLATE_OWN = ['name', 'prefixes', 'publish_auth', 'max_streams'];

const numbers = Array.from({ length: VARIANTS }, (_, n) => n);
const streamDoc = (all: Schemas, n: number) => docOf(all, 'Stream', n) as Stream;
/** A stream that writes nothing, and what it runs: every unit is the template's. */
function inheriting(all: Schemas, n: number) {
  const raw = { name: 'a', template: 't' } as Stream;
  const own = Object.fromEntries(Object.entries(docOf(all, 'Template', n)).filter(([k]) => !TEMPLATE_OWN.includes(k)));
  return { raw, resolved: { ...own, ...raw } as Stream };
}
/** raw's draft with every unit seeded from resolved, as the first edit of each does. */
function seeded(raw: Stream, resolved: Stream): Draft {
  let d = fromDoc(raw);
  const from = fromDoc(resolved);
  for (const u of UNITS) d = setUnitDraft(d, u, structuredClone(unitOf(from, u)));
  return d;
}

/** The server's schemas with one more key in every object a stream's document holds, and an object at that. */
function newer(): Schemas {
  const all = schemas();
  all.Zz = { type: 'object', properties: { id: { type: 'string' }, on: { type: 'boolean' } } };
  for (const name of schemasIn(all, 'Stream'))
    if (name !== 'Zz' && all[name]?.properties !== undefined)
      all[name].properties.zz_new = { $ref: '#/components/schemas/Zz' };
  return all;
}

/** The new key of newer() in every object a stream's document holds. */
const EVERY_OBJECT = [
  'dvr.zz_new',
  'inputs[].zz_new',
  'live.zz_new',
  'outputs.push[].zz_new',
  'outputs.zz_new',
  'thumbnail.zz_new',
  'transcode.audio.zz_new',
  'transcode.renditions[].zz_new',
  'transcode.video.zz_new',
  'transcode.watermark.zz_new',
  'transcode.zz_new',
  'zz_new',
];

describe('a document goes through the form unchanged', () => {
  it.each(numbers)("every key of the server's Stream schema, unedited (%i)", (n) => {
    const doc = streamDoc(schemas(), n);
    expect(formGaps(doc)).toEqual({ unknown: [], types: {} });
    expect(toDoc(fromDoc(doc), doc)).toEqual(doc);
  });

  it.each(numbers)("every unit of the server's Template schema, inherited and then written (%i)", (n) => {
    const { raw, resolved } = inheriting(schemas(), n);
    expect(formGaps(resolved)).toEqual({ unknown: [], types: {} });
    expect(toDoc(fromDoc(raw), raw)).toEqual(raw);
    expect(toDoc(seeded(raw, resolved), raw)).toEqual(resolved);
  });
});

describe('a key the form does not know is kept', () => {
  const doc = streamDoc(newer(), 0);

  it.each(numbers)('in every object and row of the document, and named (%i)', (n) => {
    const d = streamDoc(newer(), n);
    expect(toDoc(fromDoc(d), d)).toEqual(d);
    const paths = [...new Set(unknownIn(d).map((u) => specPath(u.path)))].sort();
    expect(paths).toEqual(EVERY_OBJECT);
  });

  it("with the template's unit, when the stream writes it", () => {
    const { raw, resolved } = inheriting(newer(), 0);
    const out = toDoc(seeded(raw, resolved), raw);
    for (const u of UNITS) expect(unitValue(out, u)).toEqual(unitValue(resolved, u));
  });

  it('with its row when the row moves, and it goes with the row', () => {
    const d = withNewIds(fromDoc(doc));
    const turned = toDoc({ ...d, inputs: [...(d.inputs ?? [])].reverse() }, doc);
    expect(turned.inputs).toEqual([...(doc.inputs ?? [])].reverse());
    const one = toDoc({ ...d, renditions: (d.renditions ?? []).slice(1) }, doc);
    expect(one.transcode?.renditions).toEqual(doc.transcode?.renditions?.slice(1));
  });

  it('with no template too, in a unit that holds nothing else', () => {
    const bare = { name: 'a', live: { zz: 1 }, outputs: { zz: 0 }, transcode: { zz: null } } as unknown as Stream;
    expect(toDoc(fromDoc(bare), bare)).toEqual(bare);
  });

  it('a change of it is an edit, an id inside it included', () => {
    const at = (id: number) => ({ name: 'a', live: { zz: { id } } }) as unknown as Stream;
    expect(sameDraft(fromDoc(at(1)), fromDoc(at(1)), at(1))).toBe(true);
    expect(sameDraft(fromDoc(at(1)), fromDoc(at(2)), at(1))).toBe(false);
  });
});

/** doc with a key the form does not know in every object and row of it, but in the headers, which are names. */
function withNew(v: unknown, key = ''): unknown {
  if (Array.isArray(v)) return v.map((x) => withNew(x));
  if (v === null || typeof v !== 'object' || key === 'headers') return v;
  return { ...Object.fromEntries(Object.entries(v).map(([k, x]) => [k, withNew(x, k)])), zz_new: { on: true } };
}

describe('the checks at Save pass over a key the form does not know', () => {
  const c = (base: Stream, resolved = base): CheckContext => ({ isNew: false, base, resolved, v201: true });
  /** Save's checks of doc, saved over itself: the form's, then the JSON's. */
  const errors = (doc: Stream, ctx = c(doc)) => [prepare(fromDoc(doc), ctx).errors, validate(doc, ctx)];
  const hd = { label: 'hd', height: 720, bitrate_kbps: 2500 };
  const src = { label: 'src', copy: true };
  const push = [{ url: 'rtmp://h/a', name: 'a' }];
  const full = {
    name: 'a',
    inputs: [{ url: 'http://h/1', headers: { 'X-A': 'b' } }, { url: 'srt://h:1' }],
    outputs: { hls: true, push },
    transcode: { renditions: [hd], audio: {}, watermark: { image: 'logo.png' }, video: { deinterlace: 'auto' } },
    dvr: { retention_hours: 2, renditions: 'all' },
    live: { segment_sec: 4 },
    thumbnail: { interval_sec: 10 },
  } as Stream;
  // The blocks that a rule takes only while they set nothing, or nothing else.
  const copied = { ...full, transcode: { renditions: [hd, src], audio: { copy: true }, watermark: {}, video: {} } };
  const passed = { ...full, transcode: { renditions: [], audio: { copy: true }, watermark: {}, video: {} } };

  it.each([
    ['encoded', full],
    ['with a copy rendition and an empty watermark', copied],
    ['with no ladder', passed],
  ])('a valid document stays valid with one in every object: %s', (_, doc) => {
    expect(errors(doc as Stream)).toEqual([{}, {}]);
    const more = withNew(doc) as Stream;
    if (doc === full) expect([...new Set(unknownIn(more).map((u) => specPath(u.path)))].sort()).toEqual(EVERY_OBJECT);
    expect(errors(more)).toEqual([{}, {}]);
    // The same, when the template gives it all.
    const raw = { name: 'a', template: 't', zz_new: 1 } as Stream;
    expect(errors(raw, c(raw, { ...more, ...raw }))).toEqual([{}, {}]);
  });

  it.each(numbers)('a fault is the same with it and without (%i)', (n) => {
    const old = streamDoc(schemas(), n);
    const found = validate(old, c(old));
    expect(Object.keys(found)).not.toEqual([]);
    const doc = streamDoc(newer(), n);
    expect(validate(doc, c(doc))).toEqual(found);
  });

  it('a key named like a member of every object is one too', () => {
    const doc = { ...passed, transcode: { ...passed.transcode, video: { constructor: 1 } } } as unknown as Stream;
    expect(errors(doc)).toEqual([{}, {}]);
  });

  it('a watermark that sets no image and no text may draw what a newer server knows', () => {
    const wm = (w: object) => ({ ...full, transcode: { renditions: [hd], watermark: w } }) as unknown as Stream;
    const neither = { 'transcode.watermark': TEXT.wmNeither };
    expect(errors(wm({ position: 'br' }))).toEqual([neither, neither]);
    const drawn = { position: 'br', zz_video: 'a.mp4' };
    expect(errors(wm(drawn))).toEqual([{}, {}]);
    // It still needs a ladder that can carry it.
    const doc = { ...full, transcode: { renditions: [src], watermark: drawn } } as unknown as Stream;
    expect(validate(doc, c(doc))).toEqual({ 'transcode.watermark': copyCarries('src') });
  });

  it('a copy rendition is still refused beside a setting that is known', () => {
    const doc = { ...full, transcode: { renditions: [{ ...src, height: 720, zz: 1 }] } } as unknown as Stream;
    expect(validate(doc, c(doc))).toEqual({ 'transcode.renditions.0': TEXT.copyOnly });
  });
});

describe('the review of a key the form does not know', () => {
  const text = (a: Stream, b: Stream) =>
    changeLines(a, b, knownUrls(a), a).map((s) => `${s.section}: ${s.lines.join(' | ')}`);
  const s = (o: object) => ({ name: 'a', inputs: [{ url: 'srt://a:1' }], ...o }) as unknown as Stream;

  it('names it by its path when it changes, comes or goes, and never shows its value', () => {
    const before = s({
      zz: 'k1',
      live: { segment_sec: 4, zz: 1 },
      outputs: { hls: true, zz: 1, push: [{ url: 'rtmp://h/a', zz: 1 }] },
      transcode: { zz: 1, renditions: [{ label: 'hd', height: 720, bitrate_kbps: 1, zz: 1 }], watermark: { zz: 1 } },
    });
    const after = s({
      zz: 'k2',
      inputs: [{ url: 'srt://a:1', zz: 'k3' }],
      live: { segment_sec: 4 },
      outputs: { hls: true, zz: 2, push: [{ url: 'rtmp://h/a' }] },
      transcode: { renditions: [{ label: 'hd', height: 720, bitrate_kbps: 1, zz: 2 }], watermark: { zz: 1 } },
    });
    expect(text(before, after)).toEqual([
      'general: zz: changed',
      'inputs: Input 1: zz: added',
      'outputs: outputs.zz: changed',
      'push: Push 1: zz: removed',
      'transcoder: transcode.zz: removed | Rendition 1: zz: changed',
      'live: live.zz: removed',
    ]);
    expect(text(before, before)).toEqual([]);
  });

  it('says that the server decides what it does, when nothing else tells', () => {
    const c = (base: Stream) => ({ isNew: false, base, resolved: base, v201: true });
    const run = (a: Stream, b: Stream) => effectsOf(a, b, c(a));
    const decides = ['The server decides what this does: this console does not know zz.'];
    expect(run(s({ zz: 1 }), s({ zz: 2 }))).toEqual(decides);
    expect(run(s({ zz: 1 }), s({}))).toEqual(decides);
    // Beside a title, it is not said that nothing which runs is touched; beside a live edit, both are said.
    expect(run(s({ zz: 1 }), s({ zz: 2, title: 'T' }))).toEqual(decides);
    expect(run(s({ zz: 1 }), s({ zz: 2, audio_language: 'vi' }))).toEqual([
      'Applied to the running stream: its viewers keep playing.',
      ...decides,
    ]);
    expect(run(s({ zz: 1 }), s({ zz: 1 }))).toEqual(['Nothing changes in how it runs.']);
  });
});
