import { type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { Button } from '../../../../ui/Button';
import { Icon } from '../../../../ui/icons';
import { type AudioDraft, newRowId, type RungRow, unitOf } from '../draft';
import type { EditorModel } from '../model';
import {
  applyPreset,
  NVENC_PRESETS,
  nextLabel,
  type PresetId,
  presetOf,
  QUALITY_PRESETS,
  X264_PRESETS,
} from '../presets';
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

const R = 'transcode.renditions' as const;
const A = 'transcode.audio' as const;

export const LADDER_REBUILDS = 'Changing the ladder or the audio rebuilds the stream: its viewers reconnect.';
export const AUDIO_PASSES = "No transcoder: the source's audio passes as it comes. Add a rendition to set the audio.";

const PASSTHROUGH = 'No renditions: the stream is passed through.';
const NO_TEMPLATE_LADDER = "No ladder: the template's ladder is not used.";

const AUDIO_OFF: AudioDraft = { copy: false, bitrate: '', channels: '', sample_rate: '' };

const PRESET_OPTIONS = [
  ...QUALITY_PRESETS.map((p) => ({ value: p.id, label: `${p.id}, ${p.bitrate_kbps} kbit/s` })),
  { value: 'custom', label: 'Custom' },
];
const ENCODERS = [
  { value: '', label: 'Default (x264)' },
  { value: 'x264', label: 'x264' },
  { value: 'nvenc', label: 'NVENC' },
];
const BFRAMES = [
  { value: '', label: 'Encoder default (2)' },
  { value: '-1', label: 'None' },
  { value: '1', label: '1' },
  { value: '2', label: '2' },
  { value: '3', label: '3' },
];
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
  height: '',
  bitrate: '',
  peak: '',
  encoder: '',
  preset: '',
  bframes: '',
  noFallback: false,
});

/** A rung's one line when closed, as typed: "{label} · {height}p · {bitrate} kbit/s", or "{label} · copy of the source". */
export function rungSummary(r: RungRow): string {
  const label = r.label === '' ? 'no label' : r.label;
  if (r.copy) return `${label} · copy of the source`;
  const h = r.height === '' ? 'no height' : `${r.height}p`;
  const b = r.bitrate === '' ? 'no bitrate' : `${r.bitrate} kbit/s`;
  return `${label} · ${h} · ${b}`;
}

/** Whether a unit value is a ladder with no rung (absent or []). */
const noRungs = (v: unknown) => !Array.isArray(v) || v.length === 0;

/**
 * Transcoder (Task 8d): the ladder (one rung per rendition, with quality
 * presets) and the audio, two units with their own marks and resets. An
 * error of the server's edit-time check on the transcoder shows at the
 * top of the card.
 */
export function TranscoderSection({ model }: { model: EditorModel }) {
  return (
    <SectionCard
      id="transcoder"
      head={
        <div className="unit-heads">
          <UnitHead model={model} unit={R} label="Renditions" />
          <UnitHead model={model} unit={A} label="Audio" />
        </div>
      }
    >
      <CardAlert text={errAt(model, 'transcode')} />
      <Ladder model={model} />
      <AudioBlock model={model} />
      <details className="editor-adv">
        <summary>
          <span>Advanced options</span>
        </summary>
        <div className="editor-adv-body">
          <p className="rebuild-hint m-0">
            <Icon name="warn" size={14} />
            {LADDER_REBUILDS}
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
  const listId = useId();
  const k = `${R}.@${row.id}`;
  const upd = (key: string, f: (r: RungRow) => RungRow) =>
    set(key, (list) => list.map((x) => (x.id === row.id ? f(x) : x)));
  const inside = Object.keys(model.errors).some((e) => e === k || e.startsWith(`${k}.`));

  // A new rung opens on its first render; a Save that puts an error inside a rung opens it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: on mount only.
  useEffect(() => {
    if (openOnMount.delete(row.id) && ref.current !== null) ref.current.open = true;
  }, []);
  useEffect(() => {
    if (inside && ref.current !== null) ref.current.open = true;
  }, [inside]);

  const nvenc = row.encoder === 'nvenc';
  const presets = nvenc ? NVENC_PRESETS : X264_PRESETS;
  // Custom chosen on a rung that matches a preset: shown as Custom until a preset is chosen again.
  // The focus stays on the select (a change of setting doesn't move it: WCAG 3.2.2).
  const [custom, setCustom] = useState(false);
  const preset = custom ? 'custom' : presetOf(row);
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
          <span className="rung-summary">{rungSummary(row)}</span>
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
              <div className="rung-grid rung-grid--size">
                <SelectField
                  label="Quality preset"
                  hint="Fills the height and the bitrate."
                  value={preset}
                  options={PRESET_OPTIONS}
                  onChange={(p) => {
                    setCustom(p === 'custom');
                    if (p !== 'custom') upd(`${k}.height`, (x) => applyPreset(x, p as PresetId));
                  }}
                />
                <TextField
                  label="Height (px)"
                  hint="Even, from 2 to 4320."
                  error={errAt(model, `${k}.height`)}
                  ekey={`${k}.height`}
                  numeric
                  className="editor-num"
                  value={row.height}
                  onChange={(height) => upd(`${k}.height`, (x) => ({ ...x, height }))}
                />
                <TextField
                  label="Bitrate (kbit/s)"
                  error={errAt(model, `${k}.bitrate_kbps`)}
                  ekey={`${k}.bitrate_kbps`}
                  numeric
                  className="editor-num"
                  value={row.bitrate}
                  onChange={(bitrate) => upd(`${k}.bitrate_kbps`, (x) => ({ ...x, bitrate }))}
                />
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
              </div>
              <div className="rung-grid">
                <SelectField
                  label="Encoder"
                  error={errAt(model, `${k}.encoder`)}
                  ekey={`${k}.encoder`}
                  value={row.encoder}
                  options={withStored(ENCODERS, row.encoder)}
                  onChange={(encoder) =>
                    upd(`${k}.encoder`, (x) => ({
                      ...x,
                      encoder,
                      noFallback: encoder === 'nvenc' ? x.noFallback : false,
                    }))
                  }
                />
                <TextField
                  label="Encoder preset"
                  hint="Empty: veryfast for x264, p4 for NVENC."
                  error={errAt(model, `${k}.preset`)}
                  ekey={`${k}.preset`}
                  mono
                  className="editor-short"
                  list={listId}
                  value={row.preset}
                  onChange={(p) => upd(`${k}.preset`, (x) => ({ ...x, preset: p }))}
                />
                <datalist id={listId}>
                  {presets.map((p) => (
                    <option key={p} value={p} />
                  ))}
                </datalist>
                <SelectField
                  label="B-frames"
                  error={errAt(model, `${k}.b_frames`)}
                  ekey={`${k}.b_frames`}
                  value={row.bframes}
                  options={withStored(BFRAMES, row.bframes)}
                  onChange={(bframes) => upd(`${k}.b_frames`, (x) => ({ ...x, bframes }))}
                />
              </div>
              <WarnNote text={model.warnings[`${k}.preset`]} />
              {nvenc && (
                <SwitchField
                  label="Fail instead of falling back to x264"
                  hint="Without it, a rendition NVENC can't open is encoded with x264."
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
