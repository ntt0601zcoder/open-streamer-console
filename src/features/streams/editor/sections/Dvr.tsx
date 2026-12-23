import type { Rendition } from '../../../../api/contract';
import { Segmented } from '../../../../ui/Segmented';
import { type DvrDraft, records } from '../draft';
import type { EditorModel } from '../model';
import { AfterSave, UnitHead } from '../UnitHead';
import { errAt, GroupError, SectionCard, TextField } from './controls';

const EMPTY: DvrDraft = { retention: '', max_size: '', record: '' };

const RECORD = [
  { value: 'all', label: 'All' },
  { value: 'first', label: 'The first' },
  { value: 'labels', label: 'Choose' },
] as const;
type Recorded = (typeof RECORD)[number]['value'];

/**
 * Which renditions are recorded (server v2.0.1): all, the first, or the
 * labels chosen from the ladder that applies, own or inherited. A chosen
 * label the ladder no longer has stays in the list, so it can be taken out.
 */
function Renditions({
  model,
  d,
  set,
}: {
  model: EditorModel;
  d: DvrDraft;
  set(key: string, f: (d: DvrDraft) => DvrDraft): void;
}) {
  const key = 'dvr.renditions';
  const ladder = model.shown('transcode.renditions');
  const rungs = ladder.known && Array.isArray(ladder.value) ? (ladder.value as Rendition[]) : [];
  // With no ladder the key does nothing, and there is nothing to choose.
  if (ladder.known && rungs.length === 0) return null;
  const labels = rungs.map((r) => r.label).filter((l) => l !== '');
  const chosen = Array.isArray(d.record) ? d.record : [];
  const lost = ladder.known ? chosen.filter((l) => !labels.includes(l)) : chosen;
  const value: Recorded = Array.isArray(d.record) ? 'labels' : d.record === 'first' ? 'first' : 'all';
  const pick = (v: Recorded) =>
    set(key, (x) => ({ ...x, record: v === 'all' ? '' : v === 'first' ? 'first' : [...labels] }));
  const toggle = (label: string, on: boolean) =>
    set(key, (x) => {
      const was = Array.isArray(x.record) ? x.record : [];
      const next = on ? [...was, label] : was.filter((l) => l !== label);
      const at = (l: string) => (labels.includes(l) ? labels.indexOf(l) : labels.length);
      return { ...x, record: next.sort((p, q) => at(p) - at(q)) };
    });
  const error = errAt(model, key);
  return (
    <div className="field" data-ekey-group={key}>
      <span className="field-label" aria-hidden="true">
        Renditions recorded
      </span>
      <Segmented
        label="Renditions recorded"
        options={RECORD}
        value={value}
        onChange={pick}
        {...(error === undefined ? {} : { error })}
      />
      {value === 'labels' && (
        <fieldset className="editor-picks">
          <legend className="visually-hidden">Renditions to record</legend>
          {[...labels, ...lost].map((l, i) => (
            // A label may be typed twice in the ladder until Save refuses it.
            // biome-ignore lint/suspicious/noArrayIndexKey: see above.
            <label key={`${l}-${i}`} className="form-check m-0">
              <input
                type="checkbox"
                className="form-check-input"
                checked={chosen.includes(l)}
                onChange={(e) => toggle(l, e.target.checked)}
              />
              <span className="form-check-label font-monospace">
                {l}
                {ladder.known && !labels.includes(l) && ' (not in the ladder)'}
              </span>
            </label>
          ))}
          {!ladder.known && (
            <p className="field-hint m-0">
              {`The labels to choose from come from ${model.template}: save first, then choose them here.`}
            </p>
          )}
        </fieldset>
      )}
      <p className="field-hint">
        {value === 'first' && labels[0] !== undefined
          ? `${labels[0]} is recorded, the one the outputs with one quality send. The audio always is.`
          : 'The audio is always recorded. Fewer renditions take less disk; a change starts at the next segment.'}
      </p>
    </div>
  );
}

/** Recording (DVR): how long recordings are kept, a size cap, and which renditions are recorded. */
export function DvrSection({ model }: { model: EditorModel }) {
  const v = model.unitView('dvr');
  const d = model.view<DvrDraft>('dvr') ?? EMPTY;
  const set = (key: string, f: (d: DvrDraft) => DvrDraft) => model.edit<DvrDraft>(key, 'dvr', (cur) => f(cur ?? EMPTY));
  return (
    <SectionCard id="dvr" head={<UnitHead model={model} unit="dvr" />}>
      {v.kind === 'after-save' ? (
        <AfterSave model={model} unit="dvr" undo={v.undo} />
      ) : (
        <>
          <div className="editor-fields editor-fields--pair">
            <TextField
              label="Keep for (hours)"
              hint="Empty or 0: no recording. Turning it off keeps what was recorded until it ages out."
              error={errAt(model, 'dvr.retention_hours')}
              ekey="dvr.retention_hours"
              numeric
              className="editor-num"
              value={d.retention}
              onChange={(retention) => set('dvr.retention_hours', (x) => ({ ...x, retention }))}
            />
            <TextField
              label="Size cap (MB)"
              hint="Empty or 0: no cap. Past the cap the oldest recordings are pruned."
              error={errAt(model, 'dvr.max_size_mb')}
              ekey="dvr.max_size_mb"
              numeric
              className="editor-num"
              value={d.max_size}
              onChange={(max_size) => set('dvr.max_size_mb', (x) => ({ ...x, max_size }))}
            />
          </div>
          {model.ctx.v201 !== false && records(d) && <Renditions model={model} d={d} set={set} />}
          <GroupError text={errAt(model, 'dvr')} />
        </>
      )}
    </SectionCard>
  );
}
