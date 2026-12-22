import { type ReactNode, useEffect, useId, useRef, useState } from 'react';
import type { Codec, ResizeMode } from '../../../../api/contract';
import { Button } from '../../../../ui/Button';
import { Icon } from '../../../../ui/icons';
import { codecText } from '../../codecText';
import {
  bframesDefault,
  CODECS,
  codecOf,
  encoderLabel,
  encoderOf,
  FRAMERATE_SUGGESTIONS,
  hasBframes,
  presetsFor,
  profileLabel,
  RESIZE_LABEL,
  takesEncoder,
} from '../codecs';
import { type AudioDraft, newRowId, type RungRow, unitOf } from '../draft';
import type { EditorModel } from '../model';
import { applyPreset, nextLabel, type PresetId, presetOf, QUALITY_PRESETS } from '../presets';
import { AfterSave, UnitHead } from '../UnitHead';
import {
  CardAlert,
  errAt,
  GroupError,
  SectionCard,
  SelectField,
  SwitchField,
  TextField,
  WarnNote,
  withStored,
} from './controls';
import { VideoBlock } from './Video';

const R = 'transcode.renditions' as const;
const A = 'transcode.audio' as const;
const V = 'transcode.video' as const;

/** What a change of the card's units does; an older server has no video settings and no gain. */
export const ladderRebuilds = (v201: boolean) =>
  `Changing the ladder${v201 ? ', the video settings' : ''} or the audio rebuilds the stream: its viewers reconnect.${v201 ? " The audio's gain alone changes while the stream runs." : ''}`;
export const AUDIO_PASSES = "No transcoder: the source's audio passes as it comes. Add a rendition to set the audio.";

export const GAIN_HINT =
  'From -30 to 30, in steps of 0.1: above 0 is louder, below is quieter. It does nothing beside a copy of the audio. A change is heard at once, with no break.';

/** The one note an older server's Transcoder section shows, in place of the controls it lacks. */
export const OLDER_TRANSCODER =
  'This server is older than v2.0.1: codec, size, frame rate and video settings arrive with Open Streamer v2.0.1.';

const PASSTHROUGH = 'No renditions: the stream is passed through.';
const NO_TEMPLATE_LADDER = "No ladder: the template's ladder is not used.";

const AUDIO_OFF: AudioDraft = { copy: false, bitrate: '', channels: '', sample_rate: '', gain: '' };

const PRESET_OPTIONS = [
  ...QUALITY_PRESETS.map((p) => ({ value: p.id, label: `${p.id}, ${p.bitrate_kbps} kbit/s` })),
  { value: 'custom', label: 'Custom' },
];
const CODEC_OPTIONS = [
  { value: '', label: `${CODECS.h264.label} (default)` },
  { value: 'h265', label: CODECS.h265.label },
  { value: 'av1', label: CODECS.av1.label },
];
const FIT_OPTIONS = [
  { value: '', label: 'Pad (default)' },
  ...(['crop', 'stretch', 'fit'] as const).map((m) => ({ value: m as string, label: RESIZE_LABEL[m] })),
];
/** No B-frames: 0 (and -1) for server v2.0.1; an older one reads 0 as its default, and only -1 as none. */
const noBframes = (v201: boolean) => ({ value: v201 ? '0' : '-1', label: 'None' });

/** The codec's encoders: its software encoder, the default, and NVENC. */
const encoderOptions = (codec: Codec) => {
  const sw = CODECS[codec].software;
  return [
    { value: '', label: `Default (${encoderLabel(sw)})` },
    { value: sw, label: encoderLabel(sw) },
    { value: 'nvenc', label: encoderLabel('nvenc') },
  ];
};

/** The B-frames a codec and profile take: only the default where there are none, a written none kept when stored. */
const bframesOptions = (codec: Codec, profile: string, value: string, v201: boolean) => {
  const dflt = { value: '', label: bframesDefault(codec, profile) };
  const none = noBframes(v201);
  if (!hasBframes(codec, profile)) return value === none.value ? [dflt, none] : [dflt];
  return [dflt, none, ...['1', '2', '3'].map((v) => ({ value: v, label: v }))];
};
const CHANNELS = [
  { value: '', label: 'Default (stereo)' },
  { value: '1', label: '1 (mono)' },
  { value: '2', label: '2 (stereo)' },
  { value: '6', label: '6 (5.1)' },
  { value: '8', label: '8 (7.1)' },
];
const RATES = [
  { value: '', label: 'Default (48000 Hz)' },
  { value: '44100', label: '44100 Hz' },
  { value: '48000', label: '48000 Hz' },
];

const emptyRung = (): RungRow => ({
  id: newRowId(),
  label: '',
  copy: false,
  codec: '',
  profile: '',
  level: '',
  width: '',
  resize: '',
  framerate: '',
  height: '',
  bitrate: '',
  peak: '',
  encoder: '',
  preset: '',
  bframes: '',
  noFallback: false,
});

/**
 * A rung's one line when closed, as typed: "{label} · copy of the source",
 * or its label, codec and profile, size and fit, frame rate, bitrate and
 * encoder, as in "720p · H.265 Main 10 · 1280×720 pad · 29.97 fps · 2500
 * kbit/s · NVENC p5". A codec, frame rate, encoder or preset at its
 * default is left out. For an older server (v201 false) it is "{label} ·
 * {height}p · {bitrate} kbit/s".
 */
export function rungSummary(r: RungRow, v201 = true): string {
  const label = r.label === '' ? 'no label' : r.label;
  if (r.copy) return `${label} · copy of the source`;
  const rate = r.bitrate === '' ? 'no bitrate' : `${r.bitrate} kbit/s`;
  if (!v201) return `${label} · ${r.height === '' ? 'no height' : `${r.height}p`} · ${rate}`;
  const codec = codecOf(r.codec);
  const spec = CODECS[codec];
  const parts = [label];
  const profile = r.profile === spec.profiles[0] ? '' : r.profile;
  if (profile !== '' || (r.codec !== '' && r.codec !== 'h264'))
    parts.push([codecText(r.codec || codec), profileLabel(profile).replace(/ \(.*\)$/, '')].filter(Boolean).join(' '));
  if (r.width === '' && r.height === '') parts.push('no size');
  else {
    const size = `${r.width || 'auto'}×${r.height || 'auto'}`;
    parts.push(r.width !== '' && r.height !== '' ? `${size} ${r.resize || 'pad'}` : size);
  }
  if (r.framerate !== '') parts.push(`${r.framerate} fps`);
  parts.push(rate);
  const enc = encoderOf(r);
  const preset = r.preset === presetsFor(codec, enc).dflt ? '' : r.preset;
  if (enc !== spec.software || preset !== '') parts.push([encoderLabel(enc), preset].filter(Boolean).join(' '));
  return parts.join(' · ');
}

const list = (names: readonly string[]) =>
  names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;

/**
 * The rung on another codec: its encoder, preset, profile and level kept
 * where the new codec takes them and cleared where it does not, and its
 * B-frames cleared for a codec without any. note names what was cleared;
 * null when nothing was.
 */
export function changeCodec(r: RungRow, codec: RungRow['codec']): { row: RungRow; note: string | null } {
  const c = codecOf(codec);
  const spec = CODECS[c];
  const encoder = takesEncoder(c, r.encoder) ? r.encoder : '';
  const row: RungRow = {
    ...r,
    codec,
    encoder,
    preset: presetsFor(c, encoderOf({ codec, encoder })).list.includes(r.preset) ? r.preset : '',
    profile: spec.profiles.includes(r.profile) ? r.profile : '',
    level: spec.levels.includes(r.level) ? r.level : '',
    bframes: spec.bframes ? r.bframes : '',
    noFallback: encoder === 'nvenc' && r.noFallback,
  };
  const cleared = (['encoder', 'preset', 'profile', 'level', 'bframes'] as const)
    .filter((f) => row[f] !== r[f])
    .map((f) => (f === 'bframes' ? 'B-frames' : f));
  if (cleared.length === 0) return { row, note: null };
  const back = cleared.length > 1 ? 'their defaults' : cleared[0] === 'B-frames' ? 'their default' : 'its default';
  return { row, note: `Codec changed: ${list(cleared)} went back to ${back}.` };
}

/** Whether a unit value is a ladder with no rung (absent or []). */
const noRungs = (v: unknown) => !Array.isArray(v) || v.length === 0;

/**
 * Transcoder (Task 8d): the ladder (one rung per rendition, with quality
 * presets), the video settings (Video.tsx; not on an older server) and the
 * audio, three units with their own marks and resets. An
 * error of the server's edit-time check on the transcoder shows at the
 * top of the card.
 */
export function TranscoderSection({ model }: { model: EditorModel }) {
  const v201 = model.ctx.v201 !== false;
  return (
    <SectionCard
      id="transcoder"
      head={
        <div className="unit-heads">
          <UnitHead model={model} unit={R} label="Renditions" />
          {v201 && <UnitHead model={model} unit={V} label="Video" />}
          <UnitHead model={model} unit={A} label="Audio" />
        </div>
      }
    >
      <CardAlert text={errAt(model, 'transcode')} />
      {!v201 && <p className="text-secondary m-0">{OLDER_TRANSCODER}</p>}
      <Ladder model={model} />
      {v201 && <VideoBlock model={model} />}
      <AudioBlock model={model} />
      <details className="editor-adv">
        <summary>
          <span>Advanced options</span>
        </summary>
        <div className="editor-adv-body">
          <p className="rebuild-hint m-0">
            <Icon name="warn" size={14} />
            {ladderRebuilds(v201)}
          </p>
        </div>
      </details>
    </SectionCard>
  );
}

function Ladder({ model }: { model: EditorModel }) {
  const v = model.unitView(R);
  const rows = model.view<RungRow[]>(R) ?? [];
  const [focusNext, setFocusNext] = useState<string | null>(null);
  const openOnMount = useRef(new Set<string>());

  useEffect(() => {
    if (focusNext === null) return;
    document.querySelector<HTMLElement>(focusNext)?.focus();
    setFocusNext(null);
  }, [focusNext]);

  const set = (key: string, f: (list: RungRow[]) => RungRow[]) =>
    model.edit<RungRow[]>(key, R, (cur) => f([...(cur ?? [])]));

  const move = (i: number, by: -1 | 1) => {
    const j = i + by;
    const row = rows[i];
    if (row === undefined || j < 0 || j >= rows.length) return;
    set(R, (list) => {
      const [r] = list.splice(i, 1);
      if (r !== undefined) list.splice(j, 0, r);
      return list;
    });
    const atEnd = j === 0 || j === rows.length - 1;
    const dir = (by === -1) !== atEnd ? 'up' : 'down';
    setFocusNext(`[data-rung="${row.id}"] [data-move="${dir}"]`);
  };

  const remove = (i: number) => {
    const row = rows[i];
    if (row === undefined) return;
    const next = rows[i + 1];
    model.removeRow(`${R}.@${row.id}`, { ...model.draft, renditions: rows.filter((_, k) => k !== i) });
    setFocusNext(next === undefined ? '[data-add="renditions"]' : `[data-rung="${next.id}"] summary`);
  };

  const add = () => {
    const r = applyPreset({ ...emptyRung(), label: nextLabel(rows, 720) }, '720p');
    openOnMount.current.add(r.id);
    set(R, (list) => [...list, r]);
    setFocusNext(`[data-ekey="${R}.@${r.id}.label"]`);
  };

  const ownEmpty = Array.isArray(unitOf(model.draft, R)) && rows.length === 0;
  // Passthrough is said only of a ladder known to be empty: an unknown one (a new stream with a
  // template typed, or /resolved unread) comes from the template, which may have a ladder.
  const eff = model.shown(R);
  const none =
    ownEmpty && model.template !== '' ? NO_TEMPLATE_LADDER : eff.known && noRungs(eff.value) ? PASSTHROUGH : null;
  return (
    <div className="editor-sub">
      <h3 className="editor-sub-title">Renditions</h3>
      {v.kind === 'after-save' ? (
        <AfterSave model={model} unit={R} undo={v.undo} />
      ) : (
        <>
          <p className="field-hint m-0">
            Each rendition is served as <code>{'<name>_<label>'}</code>. No rendition: the source is served as it comes.
          </p>
          {rows.length === 0 && none !== null && <p className="text-secondary m-0">{none}</p>}
          {rows.length > 0 && (
            <ol className="editor-rows list-unstyled">
              {rows.map((r, i) => (
                <RungItem
                  key={r.id}
                  model={model}
                  row={r}
                  index={i}
                  count={rows.length}
                  openOnMount={openOnMount.current}
                  onMove={move}
                  onRemove={remove}
                  set={set}
                />
              ))}
            </ol>
          )}
          <GroupError text={errAt(model, R)} />
          <div>
            <Button icon="plus" data-add="renditions" data-ekey={R} onClick={add}>
              Add rendition
            </Button>
          </div>
        </>
      )}
    </div>
  );
}

function RungItem({
  model,
  row,
  index: i,
  count,
  openOnMount,
  onMove,
  onRemove,
  set,
}: {
  model: EditorModel;
  row: RungRow;
  index: number;
  count: number;
  openOnMount: Set<string>;
  onMove(i: number, by: -1 | 1): void;
  onRemove(i: number): void;
  set(key: string, f: (list: RungRow[]) => RungRow[]): void;
}) {
  const ref = useRef<HTMLDetailsElement>(null);
  const uid = useId();
  const k = `${R}.@${row.id}`;
  const upd = (key: string, f: (r: RungRow) => RungRow) => {
    setCodecNote(null);
    set(key, (list) => list.map((x) => (x.id === row.id ? f(x) : x)));
  };
  /** Moves the focus to another field of the rung: for a control that goes away with the value it held. */
  const focusOn = (name: string) => ref.current?.querySelector<HTMLElement>(`[data-ekey="${k}.${name}"]`)?.focus();
  const inside = Object.keys(model.errors).some((e) => e === k || e.startsWith(`${k}.`));

  // A new rung opens on its first render; a Save that puts an error inside a rung opens it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: on mount only.
  useEffect(() => {
    if (openOnMount.delete(row.id) && ref.current !== null) ref.current.open = true;
  }, []);
  useEffect(() => {
    if (inside && ref.current !== null) ref.current.open = true;
  }, [inside]);

  const v201 = model.ctx.v201 !== false;
  const nvenc = row.encoder === 'nvenc';
  // An older server knows H.264 only: its rung is judged and worded as one.
  const codec = v201 ? codecOf(row.codec) : 'h264';
  const spec = CODECS[codec];
  const presets = presetsFor(codec, encoderOf(row));
  const software = encoderLabel(spec.software);
  const [codecNote, setCodecNote] = useState<{ codec: string; text: string } | null>(null);
  // Custom chosen on a rung that matches a preset: shown as Custom until a preset is chosen again.
  // The focus stays on the select (a change of setting doesn't move it: WCAG 3.2.2).
  const [custom, setCustom] = useState(false);
  const preset = custom ? 'custom' : presetOf(row);
  const qualityField = (
    <SelectField
      label="Quality preset"
      hint={
        v201
          ? "Fills the height and the bitrate; the width follows the source's shape."
          : 'Fills the height and the bitrate.'
      }
      value={preset}
      options={PRESET_OPTIONS}
      onChange={(p) => {
        setCustom(p === 'custom');
        if (p !== 'custom') upd(`${k}.height`, (x) => applyPreset(x, p as PresetId));
      }}
    />
  );
  const codecField = (
    <div>
      <SelectField
        label="Codec"
        error={errAt(model, `${k}.codec`)}
        ekey={`${k}.codec`}
        // A written h264 is the default, by its other name.
        value={row.codec === 'h264' ? '' : row.codec}
        options={withStored(CODEC_OPTIONS, row.codec === 'h264' ? '' : row.codec)}
        onChange={(v) => {
          const next = changeCodec(row, v as RungRow['codec']);
          upd(`${k}.codec`, (x) => changeCodec(x, v as RungRow['codec']).row);
          if (next.note !== null) setCodecNote({ codec: v, text: next.note });
        }}
      />
      {/* Always mounted, so a screen reader hears the note when it comes; an undone edit takes it away. */}
      <div role="status" className="rung-note">
        {codecNote !== null && codecNote.codec === row.codec && (
          <p className="field-hint mt-1 mb-0">{codecNote.text}</p>
        )}
      </div>
    </div>
  );
  const encoderField = (
    <SelectField
      label="Encoder"
      error={errAt(model, `${k}.encoder`)}
      ekey={`${k}.encoder`}
      value={row.encoder}
      options={withStored(encoderOptions(codec), row.encoder)}
      onChange={(encoder) =>
        upd(`${k}.encoder`, (x) => ({
          ...x,
          encoder,
          // The presets are the encoder's own: one the new encoder lacks goes back to its default.
          preset: presetsFor(codec, encoderOf({ codec, encoder })).list.includes(x.preset) ? x.preset : '',
          noFallback: encoder === 'nvenc' ? x.noFallback : false,
        }))
      }
    />
  );
  const presetField = (
    <SelectField
      label="Encoder preset"
      hint={codec === 'av1' && !nvenc ? 'Below 8 is rarely real time.' : undefined}
      error={errAt(model, `${k}.preset`)}
      ekey={`${k}.preset`}
      value={row.preset}
      options={withStored(
        [{ value: '', label: `Default (${presets.dflt})` }, ...presets.list.map((p) => ({ value: p, label: p }))],
        row.preset,
      )}
      onChange={(p) => upd(`${k}.preset`, (x) => ({ ...x, preset: p }))}
    />
  );
  const profileField = (
    <SelectField
      label="Profile"
      error={errAt(model, `${k}.profile`)}
      ekey={`${k}.profile`}
      value={row.profile}
      options={withStored(
        [
          { value: '', label: `Default (${spec.profiles[0]})` },
          ...spec.profiles.map((p) => ({ value: p, label: profileLabel(p) })),
        ],
        row.profile,
      )}
      onChange={(profile) => upd(`${k}.profile`, (x) => ({ ...x, profile }))}
    />
  );
  // Level, Fit and B-frames hide where the rung takes none, but not while they hold a value: Save's error needs its control.
  const levelField = (spec.levels.length > 0 || row.level !== '') && (
    <SelectField
      label="Level"
      error={errAt(model, `${k}.level`)}
      ekey={`${k}.level`}
      value={row.level}
      options={withStored(
        [{ value: '', label: 'Auto' }, ...spec.levels.map((l) => ({ value: l, label: l }))],
        row.level,
      )}
      onChange={(level) => {
        if (level === '' && spec.levels.length === 0) focusOn('codec');
        upd(`${k}.level`, (x) => ({ ...x, level }));
      }}
    />
  );
  const sizeHint = v201 ? { describedBy: `${uid}-size` } : {};
  const widthField = (
    <TextField
      label="Width (px)"
      error={errAt(model, `${k}.width`)}
      ekey={`${k}.width`}
      numeric
      className="editor-num"
      {...sizeHint}
      value={row.width}
      onChange={(width) => upd(`${k}.width`, (x) => ({ ...x, width }))}
    />
  );
  const heightField = (
    <TextField
      label="Height (px)"
      hint={v201 ? undefined : 'Even, from 2 to 4320.'}
      error={errAt(model, `${k}.height`)}
      ekey={`${k}.height`}
      numeric
      className="editor-num"
      {...sizeHint}
      value={row.height}
      onChange={(height) => upd(`${k}.height`, (x) => ({ ...x, height }))}
    />
  );
  // 0 is a side left out, as the checks and the server read it.
  const noWidth = Number(row.width) === 0;
  const bothSides = !noWidth && Number(row.height) !== 0;
  // A written pad is the default by its other name, but only with both sides: with one it is refused
  // at Save, and it shows as stored so that choosing the default is a change that clears it.
  const resize = row.resize === 'pad' && bothSides ? '' : row.resize;
  const fitField = (bothSides || row.resize !== '') && (
    <SelectField
      label="Fit"
      error={errAt(model, `${k}.resize_mode`)}
      ekey={`${k}.resize_mode`}
      value={resize}
      options={withStored(FIT_OPTIONS, resize)}
      onChange={(v) => {
        if (v === '' && !bothSides) focusOn(noWidth ? 'width' : 'height');
        upd(`${k}.resize_mode`, (x) => ({ ...x, resize: v as '' | ResizeMode }));
      }}
    />
  );
  const framerateField = (
    <>
      <TextField
        label="Frame rate"
        hint="Empty keeps the source's rate. A whole number from 1 to 120, N/D such as 30000/1001, or 23.976, 29.97, 59.94."
        error={errAt(model, `${k}.framerate`)}
        ekey={`${k}.framerate`}
        placeholder="Source"
        list={`${uid}-rates`}
        value={row.framerate}
        onChange={(framerate) => upd(`${k}.framerate`, (x) => ({ ...x, framerate }))}
      />
      <datalist id={`${uid}-rates`}>
        {FRAMERATE_SUGGESTIONS.map((f) => (
          <option key={f} value={f} />
        ))}
      </datalist>
    </>
  );
  const bitrateField = (
    <TextField
      label="Bitrate (kbit/s)"
      error={errAt(model, `${k}.bitrate_kbps`)}
      ekey={`${k}.bitrate_kbps`}
      numeric
      className="editor-num"
      value={row.bitrate}
      onChange={(bitrate) => upd(`${k}.bitrate_kbps`, (x) => ({ ...x, bitrate }))}
    />
  );
  const peakField = (
    <TextField
      label="Peak bitrate (kbit/s)"
      hint="Empty or 0: the same as the bitrate."
      error={errAt(model, `${k}.max_bitrate_kbps`)}
      ekey={`${k}.max_bitrate_kbps`}
      numeric
      className="editor-num"
      value={row.peak}
      onChange={(peak) => upd(`${k}.max_bitrate_kbps`, (x) => ({ ...x, peak }))}
    />
  );
  // -1 is none by its other name: it shows as None, and is written back as it is until another is chosen.
  const bframes = v201 && row.bframes === '-1' ? '0' : row.bframes;
  const bframesField = (spec.bframes || row.bframes !== '') && (
    <SelectField
      label="B-frames"
      hint={
        v201 && nvenc && spec.bframes
          ? 'A GPU may encode fewer B-frames than asked: the status shows it as B-frame caps.'
          : undefined
      }
      error={errAt(model, `${k}.b_frames`)}
      ekey={`${k}.b_frames`}
      value={bframes}
      options={withStored(bframesOptions(codec, v201 ? row.profile : '', bframes, v201), bframes)}
      onChange={(bframes) => {
        if (bframes === '' && !spec.bframes) focusOn('codec');
        upd(`${k}.b_frames`, (x) => ({ ...x, bframes }));
      }}
    />
  );
  return (
    <li className="editor-row rung" data-rung={row.id} data-row={row.id}>
      <div className="editor-row-head">
        <span className="editor-row-title">{`Rendition ${i + 1}`}</span>
        <div className="btn-list">
          <Button
            size="sm"
            variant="quiet"
            iconOnly
            icon="arrow-up"
            aria-label={`Move rendition ${i + 1} up`}
            data-move="up"
            disabled={i === 0}
            onClick={() => onMove(i, -1)}
          />
          <Button
            size="sm"
            variant="quiet"
            iconOnly
            icon="arrow-down"
            aria-label={`Move rendition ${i + 1} down`}
            data-move="down"
            disabled={i === count - 1}
            onClick={() => onMove(i, 1)}
          />
          <Button
            size="sm"
            variant="quiet"
            iconOnly
            icon="trash"
            aria-label={`Remove rendition ${i + 1}`}
            onClick={() => onRemove(i)}
          />
        </div>
      </div>
      <details className="editor-adv rung-details" ref={ref}>
        <summary>
          <span className="rung-summary">{rungSummary(row, v201)}</span>
        </summary>
        <div className="editor-adv-body">
          {errAt(model, k) !== undefined && <GroupError text={errAt(model, k)} />}
          <div className="rung-grid">
            <TextField
              label="Label"
              hint="Lower-case letters, digits and hyphens."
              error={errAt(model, `${k}.label`)}
              ekey={`${k}.label`}
              mono
              className="editor-short"
              value={row.label}
              onChange={(label) => upd(`${k}.label`, (x) => ({ ...x, label }))}
            />
            <SwitchField
              label="Copy of the source (no encode)"
              hint="The source's video as it comes, under this label."
              error={errAt(model, `${k}.copy`)}
              ekey={`${k}.copy`}
              checked={row.copy}
              onChange={(copy) =>
                upd(`${k}.copy`, (x) =>
                  copy
                    ? {
                        ...emptyRung(),
                        id: x.id,
                        label: x.label,
                        copy: true,
                      }
                    : { ...x, copy: false },
                )
              }
            />
          </div>
          {!row.copy && (
            <>
              {v201 ? (
                <>
                  <div className="rung-grid">
                    {codecField}
                    {encoderField}
                    {presetField}
                    {profileField}
                    {levelField}
                  </div>
                  <div className="rung-grid">
                    {qualityField}
                    <div className="rung-size">
                      {widthField}
                      {heightField}
                      <p className="field-hint mt-1 mb-0" id={`${uid}-size`}>
                        Even numbers. Set one side to keep the source's shape; set both to choose how it fits.
                      </p>
                    </div>
                    {fitField}
                    {framerateField}
                  </div>
                  <div className="rung-grid">
                    {bitrateField}
                    {peakField}
                    {bframesField}
                  </div>
                </>
              ) : (
                <>
                  <div className="rung-grid rung-grid--size">
                    {qualityField}
                    {heightField}
                    {bitrateField}
                    {peakField}
                  </div>
                  <div className="rung-grid">
                    {encoderField}
                    {presetField}
                    {bframesField}
                  </div>
                </>
              )}
              <WarnNote text={model.warnings[`${k}.preset`]} />
              {nvenc && (
                <SwitchField
                  label={`Fail instead of falling back to ${software}`}
                  hint={`Without it, a rendition NVENC can't open is encoded with ${software}.`}
                  error={errAt(model, `${k}.no_fallback`)}
                  ekey={`${k}.no_fallback`}
                  checked={row.noFallback}
                  onChange={(noFallback) => upd(`${k}.no_fallback`, (x) => ({ ...x, noFallback }))}
                />
              )}
            </>
          )}
        </div>
      </details>
    </li>
  );
}

/**
 * The audio unit. With no ladder (known and empty) the stream is passed
 * through: with no audio unit the block says so and shows nothing to
 * set; with one, only Copy can be saved (spec.Validate), which Save says.
 */
function AudioBlock({ model }: { model: EditorModel }) {
  const v201 = model.ctx.v201 !== false;
  const v = model.unitView(A);
  const ladder = model.shown(R);
  const eff = model.shown(A);
  const ladderEmpty = ladder.known && noRungs(ladder.value);
  const own = unitOf(model.draft, A) !== undefined;
  const a = model.view<AudioDraft>(A) ?? AUDIO_OFF;
  const set = (key: string, f: (a: AudioDraft) => AudioDraft) =>
    model.edit<AudioDraft>(key, A, (cur) => f(cur ?? AUDIO_OFF));

  let body: ReactNode;
  if (v.kind === 'after-save') body = <AfterSave model={model} unit={A} undo={v.undo} />;
  else if (ladderEmpty && eff.known && eff.value === undefined)
    body = <p className="text-secondary m-0">{AUDIO_PASSES}</p>;
  else
    body = (
      <>
        <SwitchField
          label="Copy the source's audio"
          hint="Off: the audio is encoded as AAC."
          error={errAt(model, `${A}.copy`)}
          ekey={`${A}.copy`}
          checked={a.copy}
          onChange={(copy) => set(`${A}.copy`, (x) => (copy ? { ...AUDIO_OFF, copy: true } : { ...x, copy: false }))}
        />
        {!a.copy && !(ladderEmpty && !own) && (
          <div className="editor-fields editor-fields--trio">
            <TextField
              label="Audio bitrate (kbit/s)"
              hint="Empty or 0: 128 kbit/s."
              error={errAt(model, `${A}.bitrate_kbps`)}
              ekey={`${A}.bitrate_kbps`}
              numeric
              className="editor-num"
              value={a.bitrate}
              onChange={(bitrate) => set(`${A}.bitrate_kbps`, (x) => ({ ...x, bitrate }))}
            />
            <div>
              <SelectField
                label="Channels"
                error={errAt(model, `${A}.channels`)}
                ekey={`${A}.channels`}
                value={a.channels}
                options={withStored(CHANNELS, a.channels)}
                onChange={(channels) => set(`${A}.channels`, (x) => ({ ...x, channels }))}
              />
              <WarnNote text={model.warnings[`${A}.channels`]} />
            </div>
            <SelectField
              label="Sample rate"
              error={errAt(model, `${A}.sample_rate`)}
              ekey={`${A}.sample_rate`}
              value={a.sample_rate}
              options={withStored(RATES, a.sample_rate)}
              onChange={(sample_rate) => set(`${A}.sample_rate`, (x) => ({ ...x, sample_rate }))}
            />
          </div>
        )}
        {v201 && (a.copy ? a.gain !== '' : !(ladderEmpty && !own)) && (
          <TextField
            label="Gain (dB)"
            hint={GAIN_HINT}
            error={errAt(model, `${A}.gain_db`)}
            ekey={`${A}.gain_db`}
            className="editor-num"
            placeholder="0"
            value={a.gain}
            onChange={(gain) => set(`${A}.gain_db`, (x) => ({ ...x, gain }))}
          />
        )}
        <GroupError text={errAt(model, A)} />
      </>
    );
  return (
    <div className="editor-sub">
      <h3 className="editor-sub-title">Audio</h3>
      {body}
    </div>
  );
}
