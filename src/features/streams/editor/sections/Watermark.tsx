import { useId, useMemo } from 'react';
import { ApiError } from '../../../../api/client';
import { useAssets } from '../../../../api/queries';
import { Button } from '../../../../ui/Button';
import { Icon } from '../../../../ui/icons';
import { Segmented } from '../../../../ui/Segmented';
import { AssetPreview } from '../../../assets/AssetPreview';
import type { WatermarkDraft } from '../draft';
import type { EditorModel } from '../model';
import { AfterSave, UnitHead } from '../UnitHead';
import { CardAlert, errAt, SectionCard, SelectField, type SelectOption, TextField, WarnNote } from './controls';

const W = 'transcode.watermark' as const;

type Kind = 'off' | 'image' | 'text';

const WM_OFF: WatermarkDraft = {
  text: '',
  image: '',
  font: '',
  position: '',
  opacity: '',
  size: '',
  time_zone: '',
  marginX: '',
  marginY: '',
};

const KINDS = [
  { value: 'off', label: 'Off' },
  { value: 'image', label: 'Image' },
  { value: 'text', label: 'Text' },
] as const;

/** The five positions, in reading order: the corners of a frame and its centre. */
const POSITIONS = [
  { value: 'tl', label: 'Top left' },
  { value: 'tr', label: 'Top right' },
  { value: 'c', label: 'Centre' },
  { value: 'bl', label: 'Bottom left' },
  { value: 'br', label: 'Bottom right' },
] as const;

export const TEXT_HINT =
  'At most 256 bytes. A clock can be drawn with %Y %m %d %H %M %S (and %% for a %). The time zone applies only to them.';
export const TZ_HINT = 'An IANA zone such as Asia/Ho_Chi_Minh, for the clock directives in the text. Empty: UTC.';
export const NEEDS_LADDER = 'A watermark needs at least one rendition: add one in Transcoder.';
export const copyNote = (label: string) =>
  `A rendition that copies the source's video can't carry a watermark: ${label} copies it.`;
export const ASSETS_OFF = 'Assets are off on this server (server.assets_dir).';
export const ASSETS_FAILED = 'The asset list could not be read.';

/** The kind a draft shows: the one chosen, else the one its image or text says, else Off. */
const kindOf = (w: WatermarkDraft): Kind => w.kind ?? (w.image !== '' ? 'image' : w.text !== '' ? 'text' : 'off');

type Rung = { label?: string; copy?: boolean };

/**
 * Watermark (Task 8d): Off, an image from Assets with its preview, or a
 * text with a font and a clock; the position, the opacity and the size.
 * Nothing is disabled for another section's value: notes say when the
 * ladder can't carry it, and Save checks the rules. When /assets can't be
 * read, a stored name stays selected and the section stays savable.
 */
export function WatermarkSection({ model }: { model: EditorModel }) {
  const v = model.unitView(W);
  const assets = useAssets();
  const wm = model.view<WatermarkDraft>(W) ?? WM_OFF;
  const kind = kindOf(wm);
  const set = (key: string, f: (w: WatermarkDraft) => WatermarkDraft) =>
    model.edit<WatermarkDraft>(key, W, (cur) => f(cur ?? WM_OFF));

  const choose = (k: Kind) => {
    if (k === kind) return;
    // An explicit choice: the other kind's fields go.
    if (k === 'off') model.edit<WatermarkDraft>(W, W, () => WM_OFF);
    else if (k === 'image') set(W, (x) => ({ ...x, kind: 'image', text: '', font: '', time_zone: '' }));
    else set(W, (x) => ({ ...x, kind: 'text', image: '' }));
  };

  const ladder = model.shown('transcode.renditions');
  const rungs = ladder.known && Array.isArray(ladder.value) ? (ladder.value as Rung[]) : [];
  const copy = rungs.find((r) => r.copy === true);

  const off = assets.error instanceof ApiError && assets.error.code === 'assets_off';
  const list = Array.isArray(assets.data?.assets) ? assets.data.assets : undefined;
  const names = (k: 'image' | 'font') =>
    (list ?? [])
      .filter((a) => a.kind === k)
      .map((a) => a.name)
      .sort();
  const listed = (n: string) => list?.some((a) => a.name === n) === true;
  /** A select's options: the assets of a kind, and a stored name the list lacks marked as such. */
  const opts = (k: 'image' | 'font', value: string, first: SelectOption | null): SelectOption[] => {
    const out: SelectOption[] = [];
    if (first !== null) out.push(first);
    out.push(...names(k).map((n) => ({ value: n, label: n })));
    if (value !== '' && !out.some((o) => o.value === value))
      out.push({ value, label: list === undefined && assets.error === null ? value : `${value} (not in Assets)` });
    return out;
  };
  const unread = list === undefined && assets.error !== null;

  return (
    <SectionCard id="watermark" head={<UnitHead model={model} unit={W} />}>
      <CardAlert text={errAt(model, W)} />
      {v.kind === 'after-save' ? (
        <AfterSave model={model} unit={W} undo={v.undo} />
      ) : (
        <>
          <div className="field" data-ekey-group={W}>
            <span className="field-label" aria-hidden="true">
              Watermark
            </span>
            <Segmented label="Watermark" options={KINDS} value={kind} onChange={choose} />
            <p className="field-hint">Drawn into every encoded rendition.</p>
          </div>
          {ladder.known && rungs.length === 0 && <WarnNote text={NEEDS_LADDER} />}
          {copy !== undefined && <WarnNote text={copyNote(copy.label ?? '')} />}
          {kind === 'image' && (
            <div className="wm-image">
              <div className="wm-image-pick">
                <SelectField
                  label="Image"
                  hint="A PNG or JPEG from Assets."
                  error={errAt(model, `${W}.image`)}
                  ekey={`${W}.image`}
                  className="editor-select"
                  value={wm.image}
                  options={opts(
                    'image',
                    wm.image,
                    unread && wm.image !== '' ? null : { value: '', label: 'Choose an image' },
                  )}
                  onChange={(image) => set(`${W}.image`, (x) => ({ ...x, kind: 'image', image }))}
                />
                <WarnNote text={model.warnings[`${W}.image`]} />
              </div>
              {wm.image !== '' && (list !== undefined || assets.error !== null) && (
                <AssetPreview name={wm.image} size={96} fetch={listed(wm.image)} />
              )}
            </div>
          )}
          {kind === 'text' && <TextFields model={model} wm={wm} set={set} fonts={opts('font', wm.font, BUILT_IN)} />}
          {kind !== 'off' && (off || unread) && (
            <p className="editor-warn m-0">
              <Icon name="info" size={14} />
              {off ? ASSETS_OFF : ASSETS_FAILED}
              {!off && (
                <Button size="sm" variant="quiet" onClick={() => void assets.refetch()}>
                  Retry
                </Button>
              )}
            </p>
          )}
          {kind !== 'off' && <Shared model={model} wm={wm} set={set} />}
        </>
      )}
    </SectionCard>
  );
}

const BUILT_IN: SelectOption = { value: '', label: 'Built-in DejaVu Sans' };

function TextFields({
  model,
  wm,
  set,
  fonts,
}: {
  model: EditorModel;
  wm: WatermarkDraft;
  set(key: string, f: (w: WatermarkDraft) => WatermarkDraft): void;
  fonts: SelectOption[];
}) {
  const tzList = useId();
  const zones = useMemo(
    () => (typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : []),
    [],
  );
  return (
    <div className="editor-fields">
      <TextField
        label="Text"
        hint={TEXT_HINT}
        error={errAt(model, `${W}.text`)}
        ekey={`${W}.text`}
        className="editor-url"
        value={wm.text}
        onChange={(text) => set(`${W}.text`, (x) => ({ ...x, kind: 'text', text }))}
      />
      <div className="editor-fields editor-fields--pair">
        <div>
          <SelectField
            label="Font"
            hint="A TTF or OTF from Assets."
            error={errAt(model, `${W}.font`)}
            ekey={`${W}.font`}
            className="editor-select"
            value={wm.font}
            options={fonts}
            onChange={(font) => set(`${W}.font`, (x) => ({ ...x, font }))}
          />
          <WarnNote text={model.warnings[`${W}.font`]} />
        </div>
        <div>
          <TextField
            label="Time zone"
            hint={TZ_HINT}
            error={errAt(model, `${W}.time_zone`)}
            ekey={`${W}.time_zone`}
            mono
            className="editor-short"
            list={tzList}
            value={wm.time_zone}
            onChange={(time_zone) => set(`${W}.time_zone`, (x) => ({ ...x, time_zone }))}
          />
          <datalist id={tzList}>
            {zones.map((z) => (
              <option key={z} value={z} />
            ))}
          </datalist>
          <WarnNote text={model.warnings[`${W}.time_zone`]} />
        </div>
      </div>
    </div>
  );
}

/** Position, margins (server v2.0.1), opacity and size: what both kinds share. */
function Shared({
  model,
  wm,
  set,
}: {
  model: EditorModel;
  wm: WatermarkDraft;
  set(key: string, f: (w: WatermarkDraft) => WatermarkDraft): void;
}) {
  const name = useId();
  const errId = `${name}-err`;
  const posErr = errAt(model, `${W}.position`);
  const cur = wm.position === '' ? 'tl' : wm.position;
  // The centre takes no margin: choosing it is choosing none.
  const place = (p: (typeof POSITIONS)[number]['value']) =>
    set(`${W}.position`, (x) => ({
      ...x,
      position: p === 'tl' ? '' : p,
      ...(p === 'c' ? { marginX: '', marginY: '' } : {}),
    }));
  const margins = model.ctx.v201 !== false;
  // The control a summary line focuses: the checked radio, else the first.
  const target = POSITIONS.some((p) => p.value === cur) ? cur : 'tl';
  return (
    <div className="wm-shared">
      <fieldset
        className="field wm-position"
        aria-describedby={posErr === undefined ? undefined : errId}
        data-invalid={posErr !== undefined || undefined}
      >
        <legend className="field-label">Position</legend>
        <div className="wm-frame">
          {POSITIONS.map((p) => (
            <label key={p.value} className={`form-check wm-pos wm-pos--${p.value}`}>
              <input
                type="radio"
                className="form-check-input"
                name={name}
                value={p.value}
                checked={cur === p.value}
                data-ekey={p.value === target ? `${W}.position` : undefined}
                aria-invalid={posErr === undefined ? undefined : true}
                onChange={() => place(p.value)}
              />
              <span className="form-check-label">{p.label}</span>
            </label>
          ))}
        </div>
        {posErr !== undefined && (
          <p className="field-error" id={errId}>
            <Icon name="warn" size={14} />
            {posErr}
          </p>
        )}
      </fieldset>
      <div className="editor-fields">
        {margins && (cur !== 'c' || wm.marginX !== '' || wm.marginY !== '') && (
          <div className="editor-fields editor-fields--pair">
            <TextField
              label="Margin from the side (%)"
              hint="Of the picture's width, 0 to 100. Empty: 2 % of the height."
              error={errAt(model, `${W}.margin_x_pct`)}
              ekey={`${W}.margin_x_pct`}
              decimal
              className="editor-num"
              value={wm.marginX}
              onChange={(marginX) => set(`${W}.margin_x_pct`, (x) => ({ ...x, marginX }))}
            />
            <TextField
              label="Margin from the top or bottom (%)"
              hint="Of the picture's height, 0 to 100. Empty: 2 %."
              error={errAt(model, `${W}.margin_y_pct`)}
              ekey={`${W}.margin_y_pct`}
              decimal
              className="editor-num"
              value={wm.marginY}
              onChange={(marginY) => set(`${W}.margin_y_pct`, (x) => ({ ...x, marginY }))}
            />
          </div>
        )}
        {margins && cur === 'c' && wm.marginX === '' && wm.marginY === '' && (
          <p className="field-hint m-0">The centre takes no margin.</p>
        )}
        <TextField
          label="Opacity (%)"
          hint="Empty or 0: 100 %."
          error={errAt(model, `${W}.opacity_pct`)}
          ekey={`${W}.opacity_pct`}
          numeric
          className="editor-num"
          value={wm.opacity}
          onChange={(opacity) => set(`${W}.opacity_pct`, (x) => ({ ...x, opacity }))}
        />
        <TextField
          label="Size (% of the height)"
          hint="Empty or 0: 5 % for text, 15 % for an image."
          error={errAt(model, `${W}.size_pct`)}
          ekey={`${W}.size_pct`}
          numeric
          className="editor-num"
          value={wm.size}
          onChange={(size) => set(`${W}.size_pct`, (x) => ({ ...x, size }))}
        />
      </div>
    </div>
  );
}
