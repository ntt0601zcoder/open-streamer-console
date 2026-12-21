import type { Unit } from '../../../lib/x13';
import { Button } from '../../../ui/Button';
import { SourceMark } from '../DocumentView';
import { writes } from '../inherit';
import { toDoc } from './draft';
import type { EditorModel } from './model';

/** Each unit's name in its head, where a section shows more than one. */
export const UNIT_NAME: Partial<Record<Unit, string>> = {
  layout: 'Tracks',
  audio_language: 'Language tag',
  'transcode.renditions': 'Renditions',
  'transcode.audio': 'Audio',
  'transcode.video': 'Video',
};

/**
 * A unit's inheritance mark and its reset (C-2): inherited from the
 * template, own (with Reset to template), stops inheriting when saved,
 * or not set. part names the outputs unit on the cards that are part of
 * it, whose reset resets the whole unit.
 */
export function UnitHead({
  model,
  unit,
  part = false,
  label,
}: {
  model: EditorModel;
  unit: Unit;
  part?: boolean;
  label?: string;
}) {
  const t = model.template;
  const doc = toDoc(model.draft, model.base);
  const own = writes(doc, unit);
  const wasInherited = model.inherited.includes(unit);
  const prefix = part ? 'Part of outputs: ' : label === undefined ? '' : `${label}: `;
  const rowsLeft = unit === 'inputs' && own && (model.draft.inputs?.length ?? 0) === 1 && t !== '';

  // With no template nothing is inherited: a unit set says nothing, one not set says so.
  if (t === '')
    return own ? null : (
      <div className="unit-head">
        {prefix}
        <SourceMark source="unset" template={t} />
      </div>
    );

  // Its values show only after the save (a template change, or a reset own unit): AfterSave stands in
  // for the controls and says so, so the head has the mark alone and no hint to change a value.
  if (!own && model.unitView(unit).kind === 'after-save')
    return (
      <div className="unit-head">
        <span>
          {prefix}
          <span className="src-mark" data-src="unset">{`from ${t} after the save`}</span>
        </span>
      </div>
    );

  if (!own) {
    const hint =
      model.mode === 'new' || !wasInherited
        ? `Left alone, this comes from ${t}.`
        : `Change a value to write this unit here; it then stops following ${t}.`;
    return (
      <div className="unit-head">
        <span>
          {prefix}
          {model.mode === 'new' || !wasInherited ? (
            <span className="src-mark" data-src="unset">
              {`from ${t}`}
            </span>
          ) : (
            <SourceMark source="inherited" template={t} />
          )}
        </span>
        <p className="field-hint m-0">{hint}</p>
      </div>
    );
  }

  return (
    <div className="unit-head">
      <span>
        {prefix}
        {wasInherited ? (
          <span className="src-mark" data-src="leaving">
            {`stops inheriting from ${t} when saved`}
          </span>
        ) : (
          <SourceMark source="own" template={t} />
        )}
      </span>
      <Button
        size="sm"
        variant="quiet"
        aria-label={label === undefined ? undefined : `Reset to template (${label})`}
        onClick={() => model.resetUnit(unit)}
      >
        Reset to template
      </Button>
      <p className="field-hint m-0">
        {part
          ? `Comes from ${t} again when saved, with the rest of outputs.`
          : rowsLeft
            ? `Removing this input makes the stream use ${t}'s inputs again.`
            : `Comes from ${t} again when saved.`}
      </p>
    </div>
  );
}

/**
 * In place of a unit's controls, when its values are read only after the
 * save: a reset own unit (with Undo reset), or any unit after a template
 * change.
 */
export function AfterSave({ model, unit, undo }: { model: EditorModel; unit: Unit; undo: boolean }) {
  return (
    <div className="after-save">
      <p className="text-secondary m-0">
        {undo
          ? `This comes from ${model.template} after the save. Its values show then.`
          : `This comes from ${model.template} after the save.`}
      </p>
      {undo && (
        <Button
          size="sm"
          aria-label={UNIT_NAME[unit] === undefined ? undefined : `Undo reset (${UNIT_NAME[unit]})`}
          onClick={() => model.undoReset(unit)}
        >
          Undo reset
        </Button>
      )}
    </div>
  );
}
