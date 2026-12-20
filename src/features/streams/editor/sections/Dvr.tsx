import type { DvrDraft } from '../draft';
import type { EditorModel } from '../model';
import { AfterSave, UnitHead } from '../UnitHead';
import { errAt, GroupError, SectionCard, TextField } from './controls';

const EMPTY: DvrDraft = { retention: '', max_size: '' };

/** Recording (DVR): how long recordings are kept, and a size cap. */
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
          <GroupError text={errAt(model, 'dvr')} />
        </>
      )}
    </SectionCard>
  );
}
