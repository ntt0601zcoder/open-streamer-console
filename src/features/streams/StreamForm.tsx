import type { ReactNode } from 'react';
import type { Stream } from '../../api/queries';
import { MASK, redactText } from '../../lib/redact';
import type { Unit } from '../../lib/x13';
import { Button } from '../../ui/Button';
import { Field } from '../../ui/Field';
import { Icon } from '../../ui/icons';
import { SecretField } from '../../ui/SecretField';
import { SourceMark, type UnitSource } from './DocumentView';
import { clone, inheritedUnits, seedUnit, setUnit, unitValue, writes } from './inherit';

type Input = NonNullable<Stream['inputs']>[number];
type Outputs = NonNullable<Stream['outputs']>;
type Dvr = NonNullable<Stream['dvr']>;
type Thumb = NonNullable<Stream['thumbnail']>;

/** The hint on every field whose change rebuilds the stream (R-CN13). */
export const REBUILD_HINT = 'Changing this rebuilds the stream: its viewers reconnect.';

export const MAX_INPUTS = 8;

const SWITCHES: readonly { key: 'hls' | 'dash' | 'httpts' | 'rtmp' | 'rtsp' | 'srt'; label: string }[] = [
  { key: 'hls', label: 'HLS' },
  { key: 'dash', label: 'DASH' },
  { key: 'httpts', label: 'HTTP-TS' },
  { key: 'rtmp', label: 'RTMP' },
  { key: 'rtsp', label: 'RTSP' },
  { key: 'srt', label: 'SRT' },
];

/** The units the form has fields for; the others (layout, transcode) are edited in the JSON. */
export const FORM_UNITS: readonly Unit[] = ['inputs', 'outputs', 'dvr', 'thumbnail', 'audio_language'];
const OTHER_UNITS: readonly Unit[] = ['layout', 'transcode.renditions', 'transcode.audio', 'transcode.watermark'];

/** The field paths the form can mark with a 422 error (errorsByField). */
export function formFields(draft: Stream): string[] {
  const out = ['name', 'template', 'disabled', 'inputs', 'outputs', 'outputs.srt_passphrase', 'outputs.play_auth'];
  out.push('dvr', 'dvr.retention_hours', 'dvr.max_size_mb', 'thumbnail', 'thumbnail.interval_sec', 'audio_language');
  const n = Math.max(draft.inputs?.length ?? 0, 1);
  for (let i = 0; i < n; i++) out.push(`inputs.${i}`, `inputs.${i}.url`, `inputs.${i}.timeout_sec`);
  return out;
}

/** A whole number from a number field: 0 for empty or not a number. */
const num = (v: string) => {
  const n = Number(v);
  return v.trim() === '' || !Number.isFinite(n) ? 0 : Math.trunc(n);
};

/** o without its keys that hold false, 0, '' or undefined, so the document says only what is on. */
function compact<T extends object>(o: T): T {
  const out = { ...o } as Record<string, unknown>;
  for (const [k, v] of Object.entries(out)) if (v === false || v === 0 || v === '' || v === undefined) delete out[k];
  return out as T;
}

export interface StreamFormProps {
  /** The document being edited: a copy of the stored raw record. */
  draft: Stream;
  onChange(next: Stream): void;
  /** The stored raw record, and /resolved: what marks a unit inherited and seeds it (C-2). Absent for a new stream. */
  raw?: Stream;
  resolved?: Stream;
  isNew?: boolean;
  /** 422 errors by field path (errorsByField). */
  errors?: Record<string, string>;
  /** A new stream's name refusal, from the page's own checks. */
  nameError?: string;
}

/**
 * The stream form (R-CN13): name, disabled, template, inputs, outputs,
 * DVR, thumbnail and audio language. It edits a copy of the loaded raw
 * document; every key it has no field for (transcode, layout, push,
 * headers, an input's program and pids) is written back as loaded.
 *
 * A unit the stream inherits shows the template's values, marked
 * "inherited from t". The first edit of it copies the whole unit from
 * /resolved into the draft, masks included, and changes that copy, so
 * play_auth and the passphrase stay unless the operator turns them off
 * (C-2). The save confirms each unit that stops inheriting.
 */
export function StreamForm({ draft, onChange, raw, resolved, isNew = false, errors = {}, nameError }: StreamFormProps) {
  const template = raw?.template ?? '';
  const inherited = raw !== undefined && resolved !== undefined ? inheritedUnits(raw, resolved) : [];

  const sourceOf = (u: Unit): UnitSource => (writes(draft, u) ? 'own' : inherited.includes(u) ? 'inherited' : 'unset');
  /** What a unit shows: the draft's own, else the inherited one. */
  const shown = <T,>(u: Unit): T | undefined =>
    (writes(draft, u) ? unitValue(draft, u) : inherited.includes(u) ? unitValue(resolved ?? {}, u) : undefined) as
      | T
      | undefined;
  /** Edits unit, seeding it from /resolved first when the draft inherits it. */
  const edit = <T,>(u: Unit, f: (cur: T | undefined) => unknown) => {
    const base =
      !writes(draft, u) && inherited.includes(u) && resolved !== undefined ? seedUnit(draft, resolved, u) : draft;
    onChange(setUnit(base, u, f(clone(unitValue(base, u) as T | undefined))));
  };
  const err = (k: string) => (errors[k] === undefined ? undefined : redactText(errors[k]));

  const mark = (u: Unit): ReactNode => {
    const s = sourceOf(u);
    if (s === 'own' && inherited.includes(u))
      return (
        <span className="src-mark" data-src="leaving">
          {`stops inheriting from ${template} when saved`}
        </span>
      );
    return template === '' && s === 'unset' ? null : <SourceMark source={s} template={template} />;
  };

  const inputs = shown<Input[]>('inputs') ?? [];
  const rows: Input[] = inputs.length > 0 ? inputs : [{ url: '' }];
  const outputs = shown<Outputs>('outputs') ?? {};
  const dvr = shown<Dvr>('dvr') ?? {};
  const thumb = shown<Thumb>('thumbnail') ?? {};
  const lang = shown<string>('audio_language') ?? '';

  const setInput = (i: number, patch: Partial<Input>) =>
    edit<Input[]>('inputs', (cur) => {
      const list = cur !== undefined && cur.length > 0 ? cur : [{ url: '' }];
      list[i] = compact({ ...(list[i] ?? { url: '' }), ...patch }) as Input;
      if (list[i] !== undefined && list[i].url === undefined) list[i].url = '';
      return list;
    });

  return (
    <div className="sform">
      <fieldset className="sform-group">
        <legend>Stream</legend>
        {isNew ? (
          <Field label="Name" hint="Lower-case letters, digits and hyphens." error={nameError ?? err('name')}>
            {(p) => (
              <input
                {...p}
                className="input input--mono"
                autoComplete="off"
                spellCheck={false}
                value={draft.name ?? ''}
                onChange={(e) => onChange({ ...draft, name: e.target.value })}
              />
            )}
          </Field>
        ) : null}
        <label className="check">
          <input
            type="checkbox"
            checked={draft.disabled === true}
            onChange={(e) => {
              const next = { ...draft };
              if (e.target.checked) next.disabled = true;
              else delete next.disabled;
              onChange(next);
            }}
          />
          Disabled: kept in the config, not running
        </label>
        <Field
          label="Template"
          hint="The units this stream leaves out come from it. Change it on its own: save, then edit the units it gives."
          error={err('template')}
        >
          {(p) => (
            <input
              {...p}
              className="input input--mono"
              autoComplete="off"
              spellCheck={false}
              value={draft.template ?? ''}
              onChange={(e) => {
                const next = { ...draft };
                if (e.target.value === '') delete next.template;
                else next.template = e.target.value;
                onChange(next);
              }}
            />
          )}
        </Field>
      </fieldset>

      <fieldset className="sform-group" data-invalid={err('inputs') !== undefined || undefined}>
        <legend>Inputs {mark('inputs')}</legend>
        <p className="field-hint">By priority: the first is used while it works.</p>
        {rows.map((inp, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: inputs are ordered rows without an id; a URL can repeat while typed.
          <div className="sform-input" key={i}>
            <Field label={`Input ${i + 1} URL`} error={err(`inputs.${i}.url`) ?? err(`inputs.${i}`)}>
              {(p) => (
                <input
                  {...p}
                  className="input input--mono sform-url"
                  autoComplete="off"
                  spellCheck={false}
                  value={inp.url}
                  onChange={(e) => setInput(i, { url: e.target.value })}
                />
              )}
            </Field>
            <Field label="Start limit (s)" hint="0: 10 s" error={err(`inputs.${i}.timeout_sec`)}>
              {(p) => (
                <input
                  {...p}
                  className="input sform-num"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={300}
                  value={inp.timeout_sec ?? 0}
                  onChange={(e) => setInput(i, { timeout_sec: num(e.target.value) })}
                />
              )}
            </Field>
            {inp.headers !== undefined && Object.keys(inp.headers).length > 0 && (
              <p className="field-hint sform-headers">
                Headers <span className="mono">{Object.keys(inp.headers).join(', ')}</span>: kept as stored.
              </p>
            )}
            {rows.length > 1 && (
              <Button
                variant="quiet"
                className="btn--compact sform-remove"
                aria-label={`Remove input ${i + 1}`}
                onClick={() => edit<Input[]>('inputs', (cur) => (cur ?? []).filter((_, j) => j !== i))}
              >
                Remove
              </Button>
            )}
          </div>
        ))}
        {err('inputs') !== undefined && <FieldsetError text={err('inputs') ?? ''} />}
        {rows.length < MAX_INPUTS && (
          <div>
            <Button
              icon="plus"
              onClick={() =>
                edit<Input[]>('inputs', (cur) => [...(cur !== undefined && cur.length > 0 ? cur : rows), { url: '' }])
              }
            >
              Add input
            </Button>
          </div>
        )}
      </fieldset>

      <fieldset className="sform-group" data-invalid={err('outputs') !== undefined || undefined}>
        <legend>Outputs {mark('outputs')}</legend>
        <div className="checks">
          {SWITCHES.map((s) => (
            <label className="check" key={s.key}>
              <input
                type="checkbox"
                checked={outputs[s.key] === true}
                onChange={(e) =>
                  edit<Outputs>('outputs', (cur) => compact({ ...(cur ?? {}), [s.key]: e.target.checked }))
                }
              />
              {s.label}
            </label>
          ))}
        </div>
        {raw === undefined && (draft.template ?? '') !== '' && writes(draft, 'outputs') && (
          <p className="field-hint">
            {`Writing outputs replaces template ${draft.template}'s outputs, its play token and SRT passphrase included: set them here to keep them.`}
          </p>
        )}
        <label className="check">
          <input
            type="checkbox"
            checked={outputs.play_auth === true}
            onChange={(e) =>
              edit<Outputs>('outputs', (cur) => compact({ ...(cur ?? {}), play_auth: e.target.checked }))
            }
          />
          Require a play token on every output
        </label>
        {err('outputs.play_auth') !== undefined && <FieldsetError text={err('outputs.play_auth') ?? ''} />}
        <SecretField
          label="SRT passphrase"
          hint="Asked of SRT players. Empty: none."
          value={outputs.srt_passphrase ?? ''}
          stored={resolved?.outputs?.srt_passphrase === MASK}
          onChange={(v) => edit<Outputs>('outputs', (cur) => compact({ ...(cur ?? {}), srt_passphrase: v }))}
        />
        {err('outputs.srt_passphrase') !== undefined && <FieldsetError text={err('outputs.srt_passphrase') ?? ''} />}
        {(outputs.push?.length ?? 0) > 0 && (
          <p className="field-hint">
            {outputs.push?.length === 1 ? '1 push target' : `${outputs.push?.length} push targets`}: kept as stored.
            Edit them in the JSON below.
          </p>
        )}
        {err('outputs') !== undefined && <FieldsetError text={err('outputs') ?? ''} />}
      </fieldset>

      <fieldset className="sform-group" data-invalid={err('dvr') !== undefined || undefined}>
        <legend>Recording (DVR) {mark('dvr')}</legend>
        <div className="sform-row">
          <Field label="Keep for (hours)" hint="0: no recording" error={err('dvr.retention_hours')}>
            {(p) => (
              <input
                {...p}
                className="input sform-num"
                type="number"
                inputMode="numeric"
                min={0}
                value={dvr.retention_hours ?? 0}
                onChange={(e) =>
                  edit<Dvr>('dvr', (cur) => compact({ ...(cur ?? {}), retention_hours: num(e.target.value) }))
                }
              />
            )}
          </Field>
          <Field label="Size cap (MB)" hint="0: no cap" error={err('dvr.max_size_mb')}>
            {(p) => (
              <input
                {...p}
                className="input sform-num"
                type="number"
                inputMode="numeric"
                min={0}
                value={dvr.max_size_mb ?? 0}
                onChange={(e) =>
                  edit<Dvr>('dvr', (cur) => compact({ ...(cur ?? {}), max_size_mb: num(e.target.value) }))
                }
              />
            )}
          </Field>
        </div>
        {err('dvr') !== undefined && <FieldsetError text={err('dvr') ?? ''} />}
      </fieldset>

      <fieldset className="sform-group" data-invalid={err('thumbnail') !== undefined || undefined}>
        <legend>Thumbnail {mark('thumbnail')}</legend>
        <Field
          label="Seconds between shots"
          hint={
            <>
              0: no thumbnail. <RebuildHint />
            </>
          }
          error={err('thumbnail.interval_sec')}
        >
          {(p) => (
            <input
              {...p}
              className="input sform-num"
              type="number"
              inputMode="numeric"
              min={0}
              max={3600}
              value={thumb.interval_sec ?? 0}
              onChange={(e) =>
                edit<Thumb>('thumbnail', (cur) => compact({ ...(cur ?? {}), interval_sec: num(e.target.value) }))
              }
            />
          )}
        </Field>
        {err('thumbnail') !== undefined && <FieldsetError text={err('thumbnail') ?? ''} />}
      </fieldset>

      <fieldset className="sform-group">
        <legend>Audio language {mark('audio_language')}</legend>
        <Field
          label="Language tag"
          hint="A BCP 47 tag such as en or vi. Empty: not declared."
          error={err('audio_language')}
        >
          {(p) => (
            <input
              {...p}
              className="input input--mono sform-short"
              autoComplete="off"
              spellCheck={false}
              value={lang}
              onChange={(e) => edit<string>('audio_language', () => e.target.value)}
            />
          )}
        </Field>
      </fieldset>

      {!isNew && (
        <div className="sform-other">
          <p>Edited in the JSON below:</p>
          <ul>
            {OTHER_UNITS.map((u) => (
              <li key={u}>
                <span className="mono">{u}</span> {mark(u) ?? <SourceMark source={sourceOf(u)} template={template} />}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/** The rebuild warning, with its icon: a hint, never colour alone. */
export function RebuildHint() {
  return (
    <span className="rebuild-hint">
      <Icon name="warn" size={14} />
      {REBUILD_HINT}
    </span>
  );
}

function FieldsetError({ text }: { text: string }) {
  return (
    <p className="field-error">
      <Icon name="warn" size={14} />
      {text}
    </p>
  );
}
