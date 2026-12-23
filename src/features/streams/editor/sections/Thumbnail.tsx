import type { ThumbnailDraft } from '../draft';
import { RebuildHint } from '../fields';
import type { EditorModel } from '../model';
import { AfterSave, UnitHead } from '../UnitHead';
import { errAt, GroupError, SectionCard, TextField } from './controls';

const EMPTY: ThumbnailDraft = { interval: '', height: '', quality: '' };

/** Thumbnail: how often a still is taken, its height and its JPEG quality. */
export function ThumbnailSection({ model }: { model: EditorModel }) {
  const v = model.unitView('thumbnail');
  const t = model.view<ThumbnailDraft>('thumbnail') ?? EMPTY;
  const set = (key: string, f: (t: ThumbnailDraft) => ThumbnailDraft) =>
    model.edit<ThumbnailDraft>(key, 'thumbnail', (cur) => f(cur ?? EMPTY));
  return (
    <SectionCard id="thumbnail" head={<UnitHead model={model} unit="thumbnail" />}>
      {v.kind === 'after-save' ? (
        <AfterSave model={model} unit="thumbnail" undo={v.undo} />
      ) : (
        <>
          <div className="editor-fields editor-fields--trio">
            <TextField
              label="Seconds between shots"
              hint={
                <>
                  Empty or 0: no thumbnail. <RebuildHint />
                </>
              }
              error={errAt(model, 'thumbnail.interval_sec')}
              ekey="thumbnail.interval_sec"
              numeric
              className="editor-num"
              value={t.interval}
              onChange={(interval) => set('thumbnail.interval_sec', (x) => ({ ...x, interval }))}
            />
            <TextField
              label="Height (px)"
              hint="Empty or 0: 180 px."
              error={errAt(model, 'thumbnail.height')}
              ekey="thumbnail.height"
              numeric
              className="editor-num"
              value={t.height}
              onChange={(height) => set('thumbnail.height', (x) => ({ ...x, height }))}
            />
            <TextField
              label="JPEG quality"
              hint="Empty or 0: 80."
              error={errAt(model, 'thumbnail.quality')}
              ekey="thumbnail.quality"
              numeric
              className="editor-num"
              value={t.quality}
              onChange={(quality) => set('thumbnail.quality', (x) => ({ ...x, quality }))}
            />
          </div>
          <GroupError text={errAt(model, 'thumbnail')} />
        </>
      )}
    </SectionCard>
  );
}
