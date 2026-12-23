import { useCallback, useMemo, useRef, useState } from 'react';
import { ApiError } from '../../../api/client';
import { type Stream, useAssets, useV201 } from '../../../api/queries';
import { type Unit, unitAt } from '../../../lib/x13';
import { SECTIONS, type SectionId, sectionOf } from '../config/sections';
import { canonical, inheritedUnits, planSave, protectionLost, sameDoc, setUnit, unitValue, writes } from '../inherit';
import { type Against, type Pin, type PutOutcome, prettyJson, type StreamEditor, useStreamEditor } from '../SaveFlow';
import { probeName, type Taken, useNewStream } from './create';
import {
  type Draft,
  dropRow,
  fromDoc,
  keyed,
  type PushRow,
  prepare,
  type RowMap,
  rowChecks,
  rowMap,
  sameDraft,
  sameUnit,
  settle,
  setUnitDraft,
  toDoc,
  unitFromDoc,
  unitOf,
} from './draft';
import { type CheckContext, type Effective, effectiveUnit } from './effective';
import { formGaps, labelOf, placeServerErrors, specPath, unknownIn } from './fields';
import { changeLines, effectsOf, knownUrls, reviewNotes } from './review';
import { parseDoc } from './sections/Advanced';
import { validate, warnings as warningsOf } from './validate';

export interface Review {
  /** What Confirm save sends. */
  doc: Stream;
  /** What it is judged against. */
  at: Against;
  /** The stored record; null for a new stream. */
  before: Stream | null;
  /** knownUrls(before, resolved, at.base): the URLs shown as they are. */
  known: ReadonlySet<string>;
  /** The stored record changed since the draft began. */
  behind: boolean;
  lines: { section: SectionId; lines: string[] }[];
  effects: string[];
  /** `{section}: {label}: {text}`. */
  warnings: string[];
  /** reviewNotes on doc: a policy that goes, what the outputs make of the codecs; never blocking. */
  notes: string[];
  inherit: { units: Unit[]; template: string; lost: string[] } | null;
  templateLines: string[] | null;
}

/** Where the page moves focus next; n makes each request new. */
export interface FocusRequest {
  target: 'summary' | 'review' | 'save' | 'json';
  n: number;
}

/** How a unit shows in its section: its controls, or the line that it comes from the template after the save. */
export type UnitView = { kind: 'controls' } | { kind: 'after-save'; undo: boolean };

export interface EditorModel {
  mode: 'edit' | 'new';
  /** '' for a new stream until typed. */
  name: string;
  draft: Draft;
  /** The pin of the surface in use: the stored raw record, or {} for new. */
  base: Stream;
  resolved: Stream | undefined;
  ctx: CheckContext;
  template: string;
  /** The units the base inherits now; [] for new. */
  inherited: Unit[];
  surface: 'form' | 'json';
  jsonText: string;
  dirty: boolean;
  busy: boolean;
  /** Draft keys in the form, index paths in JSON: client checks, then the 422 fields. */
  errors: Record<string, string>;
  warnings: Record<string, string>;
  /** A 422's errors that no field takes: shown in the summary as they are. */
  unplaced: string[];
  /** The summary's own line (Fix these before editing as JSON.). */
  summaryNote: string | null;
  error: unknown;
  refusal: string | null;
  notice: string | null;
  taken: Taken | null;
  review: Review | null;
  restored: boolean;
  behind: boolean;
  focus: FocusRequest | null;
  change(key: string, d: Draft): void;
  /** Remove: the draft and every error under the row, in one update. */
  removeRow(rowKey: string, d: Draft): void;
  setJsonText(t: string): void;
  toJson(): void;
  toForm(): void;
  save(): void;
  confirm(): void;
  back(): void;
  keepInheriting(unit: Unit): void;
  discard(): void;
  /** The unit as the stream would run it after a save of the draft. */
  shown(unit: Unit): Effective;
  /** The unit's draft value to show: the draft's own, else the inherited one; undefined when none. */
  view<T>(unit: Unit): T | undefined;
  unitView(unit: Unit): UnitView;
  /** A control's edit of unit: the first edit of an inherited unit seeds it from /resolved. */
  edit<T>(key: string, unit: Unit, f: (cur: T | undefined) => T): void;
  resetUnit(unit: Unit): void;
  undoReset(unit: Unit): void;
  /** The sections whose values differ from the base. */
  edited: ReadonlySet<SectionId>;
  /** The stream's own keys that the form does not know, rows as []: a save sends them back. */
  unknown: readonly string[];
  /** Those that only its template gives it: they stay there until the draft writes their unit. */
  unknownInherited: readonly string[];
  editor?: StreamEditor;
}

export const JSON_BLOCKED = 'The JSON has an error: fix it, or undo it, before saving.';
export const JSON_NO_FORM = 'The JSON has an error: fix it, or undo it, before going back to the form.';
export const FIX_BEFORE_JSON = 'Fix these before editing as JSON.';
export const NOTHING_TO_SAVE = 'Nothing to save.';
export const ALL_INHERIT = 'Nothing to save: every unit keeps inheriting.';

/** What both modes give the model: the draft, its surfaces and the PUT. */
interface Host {
  mode: 'edit' | 'new';
  draft: Draft;
  pin: Pin;
  surface: 'form' | 'json';
  json: { text: string } | null;
  dirty: boolean;
  busy: boolean;
  error: unknown;
  restored: boolean;
  /** The ETag the page loaded, for behind. */
  etag: string | undefined;
  resolved: Stream | undefined;
  setError(e: unknown): void;
  setDraft(d: Draft): void;
  setJsonText(t: string): void;
  toJson(): void;
  toForm(doc: Stream): void;
  discard(): void;
  put(doc: Stream, at: Against): Promise<PutOutcome>;
  editor?: StreamEditor;
}

/** A key's line in the review's warnings and the summary: `{section}: {label}: {text}`. */
export function keyLine(key: string, text: string, d: Draft): string {
  const sec = sectionOf(key);
  const title = SECTIONS.find((s) => s.id === sec)?.title ?? 'Stream';
  return `${title}: ${labelOf(key, d)}: ${text}`;
}

const units = (d: SectionId) => SECTIONS.find((s) => s.id === d)?.units ?? [];

/** The texts for people, which are the stream's own like its name. */
const TEXTS = ['title', 'description', 'tags'] as const;

/** The fields of the outputs unit each of its three cards shows; the keys no card knows count on the first. */
const OUTPUT_PART: Partial<Record<SectionId, readonly string[]>> = {
  outputs: ['hls', 'dash', 'httpts', 'rtmp', 'rtsp', 'srt', 'unknown'],
  protection: ['play_auth', 'srt_passphrase'],
  push: ['push'],
};

/**
 * The editor's one model (Task 8b), for both modes and both surfaces:
 * checks at Save only, the two-step save with its review, the 422 placed
 * on the controls by row id, Keep inheriting, and the JSON switch.
 */
function useModel(
  name: string,
  host: Host,
  overwriteRef?: { current?: (m: Stream, at: Against) => void },
): EditorModel {
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [warnings, setWarnings] = useState<Record<string, string>>({});
  const [unplaced, setUnplaced] = useState<string[]>([]);
  const [summaryNote, setSummaryNote] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [taken, setTaken] = useState<Taken | null>(null);
  const [review, setReview] = useState<Review | null>(null);
  const [focus, setFocus] = useState<FocusRequest | null>(null);
  const [probing, setProbing] = useState(false);
  const rows = useRef<RowMap>(rowMap(host.draft));
  const n = useRef(0);
  const focusOn = (target: FocusRequest['target']) => setFocus({ target, n: ++n.current });

  const isNew = host.mode === 'new';
  const base = host.pin.base;
  const resolved = host.resolved;
  // The asset names, for Save's "not in Assets" warnings; none while the list is off, failing or unread.
  const assetList = useAssets().data;
  const assets = useMemo(
    () => (Array.isArray(assetList?.assets) ? new Set(assetList.assets.map((a) => a.name)) : undefined),
    [assetList],
  );
  // Whether the server takes v2.0.1's fields: the controls and the checks follow it.
  const v201 = useV201();
  const ctxOf = useCallback(
    (b: Stream, r: Stream | undefined): CheckContext => ({
      isNew,
      base: b,
      resolved: r,
      v201,
      ...(assets === undefined ? {} : { assets }),
    }),
    [isNew, assets, v201],
  );
  const ctx: CheckContext = useMemo(() => ctxOf(base, resolved), [ctxOf, base, resolved]);
  const inherited = useMemo(
    () => (isNew || resolved === undefined ? [] : inheritedUnits(base, resolved)),
    [isNew, base, resolved],
  );
  const baseDraft = useMemo(() => fromDoc(base), [base]);
  const inheritedDraft = useMemo(() => (resolved === undefined ? null : fromDoc(resolved)), [resolved]);
  const draft = host.draft;
  const doc = useMemo(() => toDoc(draft, base), [draft, base]);

  const clearMessages = () => {
    setNotice(null);
    setRefusal(null);
    setTaken(null);
    setSummaryNote(null);
    setUnplaced([]);
    host.setError(null);
  };

  /** The review of doc against at, or a refusal; null when nothing is to be saved. */
  const judge = (
    d: Stream,
    at: Against,
    warns: string[],
    behind = !isNew && host.etag !== at.etag,
  ): Review | { refuse: string } | null => {
    if (sameDoc(d, at.base) && !isNew) return null;
    const known = knownUrls(at.base, at.resolved, host.pin.base);
    const before = isNew ? null : at.base;
    const lines = changeLines(at.base, d, known, isNew ? undefined : at.resolved);
    const c = ctxOf(at.base, at.resolved);
    const out: Review = {
      doc: d,
      at,
      before,
      known,
      behind,
      lines,
      effects: effectsOf(before, d, c),
      warnings: warns,
      notes: reviewNotes(d, c),
      inherit: null,
      templateLines: null,
    };
    if (isNew || at.resolved === undefined) return out;
    const plan = planSave(at.base, at.resolved, d);
    switch (plan.kind) {
      case 'refuse':
        return { refuse: plan.message };
      case 'template':
        return { ...out, templateLines: plan.lines };
      case 'inherit':
        return {
          ...out,
          inherit: {
            units: plan.units,
            template: plan.template,
            lost: plan.units.includes('outputs') ? protectionLost(at.resolved, d, ['outputs']) : [],
          },
        };
      case 'save':
        return out;
    }
  };

  const open = (r: Review | { refuse: string } | null, emptyText = NOTHING_TO_SAVE) => {
    if (r === null) {
      setReview(null);
      setNotice(emptyText);
      focusOn('save');
      return;
    }
    if ('refuse' in r) {
      setReview(null);
      setRefusal(r.refuse);
      focusOn('save');
      return;
    }
    setReview(r);
    focusOn('review');
  };

  // After a 412, Overwrite with mine shows the review again against the fresh record. Its warnings
  // are judged against that record too. It has no behind note: the merge has just shown the record it
  // is judged against, and the page's own read may not have caught up with it yet.
  if (overwriteRef !== undefined)
    overwriteRef.current = (mine, at) => {
      clearMessages();
      const w = warningsOf(mine, ctxOf(at.base, at.resolved));
      const json = host.surface === 'json';
      // The form's warnings are keyed by row, as prepare keys them; the draft can't change under the merge.
      const placed = json ? w : keyed(w, rows.current, draft);
      setWarnings(placed);
      const warns = Object.entries(placed).map(([k, t]) => keyLine(k, t, json ? fromDoc(mine) : draft));
      open(judge(mine, at, warns, false));
    };

  const save = () => {
    clearMessages();
    setErrors({});
    setWarnings({});
    let d: Stream;
    let at: Against;
    let warnLines: string[];
    if (host.surface === 'json') {
      const p = parseDoc(host.json?.text ?? '');
      if ('error' in p) {
        setRefusal(JSON_BLOCKED);
        focusOn('json');
        return;
      }
      d = p.doc;
      at = { base: host.pin.base, etag: host.pin.etag, resolved };
      const c = ctxOf(at.base, resolved);
      const errs = { ...validate(d, c), ...formGaps(d).types };
      const w = warningsOf(d, c);
      setWarnings(w);
      if (Object.keys(errs).length > 0) {
        setErrors(errs);
        focusOn('summary');
        return;
      }
      warnLines = Object.entries(w).map(([k, t]) => keyLine(k, t, fromDoc(d)));
    } else {
      const p = prepare(draft, ctx);
      rows.current = p.rows;
      setWarnings(p.warnings);
      if (Object.keys(p.errors).length > 0) {
        setErrors(p.errors);
        focusOn('summary');
        return;
      }
      d = p.doc;
      at = { base: host.pin.base, etag: host.pin.etag, resolved };
      warnLines = Object.entries(p.warnings).map(([k, t]) => keyLine(k, t, draft));
    }
    if (!isNew) {
      open(judge(d, at, warnLines));
      return;
    }
    const nm = d.name ?? '';
    setProbing(true);
    probeName(nm)
      .then((t) => {
        if (t !== null) {
          setTaken(t);
          focusOn('save');
        } else open(judge(d, at, warnLines));
      })
      .catch((e: unknown) => host.setError(e))
      .finally(() => setProbing(false));
  };

  /** A 422's errors on their controls; what places nowhere stays in the summary and the banner. */
  const place = (err: ApiError, sent: Stream) => {
    const { placed, unplaced: rest } = placeServerErrors(err.details, sent);
    setErrors(host.surface === 'form' ? keyed(placed, rows.current, draft) : placed);
    setUnplaced(rest);
    if (rest.length > 0 || Object.keys(placed).length === 0)
      host.setError(new ApiError(err.status, err.code, err.message, rest, err.retryAfter));
    focusOn('summary');
  };

  const confirm = () => {
    const r = review;
    if (r === null) return;
    const send = async () => {
      if (isNew) {
        setProbing(true);
        try {
          const t = await probeName(r.doc.name ?? '');
          if (t !== null) {
            setReview(null);
            setTaken(t);
            focusOn('save');
            return;
          }
        } catch (e) {
          setReview(null);
          host.setError(e);
          return;
        } finally {
          setProbing(false);
        }
      }
      const out = await host.put(r.doc, r.at);
      setReview(null);
      switch (out.kind) {
        case 'saved':
          setErrors({});
          setWarnings({});
          setUnplaced([]);
          return;
        case 'invalid':
          place(out.error, r.doc);
          return;
        case 'conflict':
        case 'failed':
          focusOn('save');
          return;
      }
    };
    void send();
  };

  const back = () => {
    setReview(null);
    focusOn('save');
  };

  const keepInheriting = (unit: Unit) => {
    const r = review;
    if (r === null) return;
    const d = setUnit(r.doc, unit, undefined);
    if (host.surface === 'json') host.setJsonText(prettyJson(d));
    else host.setDraft(setUnitDraft(draft, unit, undefined));
    if (sameDoc(d, r.at.base)) {
      setReview(null);
      setNotice(ALL_INHERIT);
      focusOn('save');
      return;
    }
    const errs = validate(d, ctxOf(r.at.base, r.at.resolved));
    if (Object.keys(errs).length > 0) {
      setReview(null);
      setErrors(host.surface === 'form' ? keyed(errs, rows.current, draft) : errs);
      focusOn('summary');
      return;
    }
    open(judge(d, r.at, r.warnings), ALL_INHERIT);
  };

  const change = useCallback(
    (key: string, d: Draft) => {
      host.setDraft(d);
      setErrors((e) => {
        if (e[key] === undefined) return e;
        const { [key]: _, ...rest } = e;
        return rest;
      });
      setNotice(null);
      setRefusal(null);
      setTaken(null);
    },
    [host.setDraft],
  );

  const removeRow = (rowKey: string, d: Draft) => {
    host.setDraft(d);
    setErrors((e) => dropRow(e, rowKey));
    setWarnings((w) => dropRow(w, rowKey));
    setNotice(null);
  };

  const discard = () => {
    host.discard();
    setErrors({});
    setWarnings({});
    setReview(null);
    clearMessages();
  };

  const toJson = () => {
    clearMessages();
    const heads = Object.fromEntries(Object.entries(rowChecks(draft)).filter(([k]) => k.includes('.headers.')));
    if (Object.keys(heads).length > 0) {
      setErrors(heads);
      setSummaryNote(FIX_BEFORE_JSON);
      focusOn('summary');
      return;
    }
    setErrors({});
    setWarnings({});
    host.toJson();
    focusOn('json');
  };

  const toForm = () => {
    setNotice(null);
    setRefusal(null);
    const p = parseDoc(host.json?.text ?? '');
    if ('error' in p) {
      setRefusal(JSON_NO_FORM);
      focusOn('json');
      return;
    }
    const gaps = formGaps(p.doc, v201);
    // A key that the server sent is kept by the form; one typed here that it did not send may be a slip.
    const stored = new Set([base, resolved ?? {}].flatMap((s) => formGaps(s, v201).unknown.map(specPath)));
    const paths = [...gaps.unknown.filter((k) => !stored.has(specPath(k))), ...Object.keys(gaps.types)];
    if (paths.length > 0) {
      setRefusal(`The form can't show ${paths.join(', ')}. Fix them here, or save from here.`);
      focusOn('json');
      return;
    }
    setErrors({});
    setWarnings({});
    setUnplaced([]);
    host.toForm(p.doc);
  };

  // Inheritance (C-2): what each unit shows, its first edit, and its reset.
  const shown = (unit: Unit) => effectiveUnit(doc, ctx, unit);
  const tplChanged = !isNew && (draft.template ?? '') !== (base.template ?? '');
  const unitView = (unit: Unit): UnitView => {
    if (isNew || writes(doc, unit) || draft.template === '') return { kind: 'controls' };
    if (tplChanged) return { kind: 'after-save', undo: false };
    if (writes(base, unit)) return { kind: 'after-save', undo: true };
    return { kind: 'controls' };
  };
  const view = <T>(unit: Unit): T | undefined => {
    const own = unitOf(draft, unit);
    if (own !== undefined) return own as T;
    if (inheritedDraft !== null && inherited.includes(unit) && !tplChanged) return unitOf(inheritedDraft, unit) as T;
    return undefined;
  };
  const edit = <T>(key: string, unit: Unit, f: (cur: T | undefined) => T) => {
    let cur = unitOf(draft, unit) as T | undefined;
    if (cur === undefined && inheritedDraft !== null && inherited.includes(unit) && !tplChanged)
      cur = structuredClone(unitOf(inheritedDraft, unit)) as T | undefined;
    change(key, setUnitDraft(draft, unit, f(cur)));
  };
  const resetUnit = (unit: Unit) => change(unit, setUnitDraft(draft, unit, undefined));
  const undoReset = (unit: Unit) => change(unit, setUnitDraft(draft, unit, unitFromDoc(base, unit)));

  const edited = useMemo(() => {
    const out = new Set<SectionId>();
    for (const s of SECTIONS) {
      if (s.id === 'general') {
        if (
          draft.name !== baseDraft.name ||
          draft.template !== baseDraft.template ||
          draft.disabled !== baseDraft.disabled ||
          TEXTS.some((k) => settle(draft, base)[k] !== settle(baseDraft, base)[k]) ||
          canonical(draft.unknown) !== canonical(baseDraft.unknown)
        )
          out.add('general');
        continue;
      }
      if (OUTPUT_PART[s.id] !== undefined) {
        // The outputs unit spans three cards: each is edited when its own fields change.
        const pick = (d: Draft) => {
          const o = (unitOf(settle(d, base), 'outputs') ??
            (inheritedDraft === null ? undefined : unitOf(inheritedDraft, 'outputs'))) as
            | Record<string, unknown>
            | undefined;
          return JSON.stringify(
            (OUTPUT_PART[s.id] ?? []).map((k) =>
              k === 'push'
                ? ((o?.push as PushRow[] | undefined) ?? []).map((p) => [p.url, p.name, p.off, p.unknown])
                : o?.[k],
            ),
          );
        };
        const moved = pick(draft) !== pick(baseDraft);
        const written =
          (unitOf(settle(draft, base), 'outputs') === undefined) !== (unitOf(baseDraft, 'outputs') === undefined);
        if (moved || (s.id === 'outputs' && written)) out.add(s.id);
        continue;
      }
      if (units(s.id).some((u) => !sameUnit(draft, baseDraft, u, base))) out.add(s.id);
    }
    if (canonical(draft.transcodeUnknown) !== canonical(baseDraft.transcodeUnknown)) out.add('transcoder');
    return out;
  }, [draft, baseDraft, base, inheritedDraft]);

  const unknown = useMemo(() => {
    const paths = (s: Stream | undefined) => unknownIn(s ?? {}).map((u) => specPath(u.path));
    const own = new Set(paths(doc));
    const stored = new Set(paths(base));
    // The template's: what /resolved holds and neither the record nor the draft does, in no unit that the draft writes itself.
    const given = tplChanged
      ? []
      : paths(resolved).filter((p) => {
          const unit = unitAt(p);
          return !stored.has(p) && !own.has(p) && (unit === undefined || !writes(doc, unit));
        });
    return { own: [...own], inherited: [...new Set(given)] };
  }, [doc, base, resolved, tplChanged]);

  return {
    mode: host.mode,
    name: isNew ? draft.name : name,
    draft,
    base,
    resolved,
    ctx,
    template: draft.template,
    inherited,
    surface: host.surface,
    jsonText: host.json?.text ?? '',
    dirty: host.dirty,
    busy: host.busy || probing,
    errors,
    warnings,
    unplaced,
    summaryNote,
    error: host.error,
    refusal,
    notice,
    taken,
    review,
    restored: host.restored,
    behind: !isNew && (host.surface === 'json' || host.dirty) && host.etag !== host.pin.etag,
    focus,
    change,
    removeRow,
    setJsonText: (t) => {
      host.setJsonText(t);
      setNotice(null);
    },
    toJson,
    toForm,
    save,
    confirm,
    back,
    keepInheriting,
    discard,
    shown,
    view,
    unitView,
    edit,
    resetUnit,
    undoReset,
    edited,
    unknown: unknown.own,
    unknownInherited: unknown.inherited,
    ...(host.editor === undefined ? {} : { editor: host.editor }),
  };
}

/** An existing stream's model: useStreamEditor's draft, pins and requests. */
export function useEditModel(name: string, raw: Stream, etag: string | undefined, resolved: Stream): EditorModel {
  const overwrite = useRef<((m: Stream, at: Against) => void) | undefined>(undefined);
  const ed = useStreamEditor(name, raw, etag, resolved, (m, at) => overwrite.current?.(m, at));
  const host: Host = {
    mode: 'edit',
    draft: ed.draft,
    pin: ed.pin,
    surface: ed.surface,
    json: ed.json,
    dirty: ed.dirty,
    busy: ed.busy,
    error: ed.error,
    restored: ed.restored,
    etag,
    resolved,
    setError: ed.setError,
    setDraft: ed.setDraft,
    setJsonText: ed.setJsonText,
    toJson: ed.toJson,
    toForm: ed.toForm,
    discard: ed.discard,
    put: ed.put,
    editor: ed,
  };
  return useModel(name, host, overwrite);
}

/** A new stream's model, from its first draft. */
export function useNewModel(initial: Draft): EditorModel {
  const ns = useNewStream(initial);
  const host: Host = {
    mode: 'new',
    draft: ns.draft,
    pin: ns.pin,
    surface: ns.surface,
    json: ns.json,
    dirty: ns.dirty,
    busy: ns.busy,
    error: ns.error,
    restored: false,
    etag: undefined,
    resolved: undefined,
    setError: ns.setError,
    setDraft: ns.setDraft,
    setJsonText: ns.setJsonText,
    toJson: ns.toJson,
    toForm: ns.toForm,
    discard: ns.discard,
    put: ns.put,
  };
  return useModel('', host);
}

/** The units of a section that the draft writes, for a test or a view. */
export const writtenIn = (m: EditorModel, id: SectionId) =>
  units(id).filter((u) => unitValue(toDoc(m.draft, m.base), u) !== undefined);

export { sameDraft };
