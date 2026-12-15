import type { Stream } from '../../../../api/queries';
import { useSession } from '../../../../api/queries';
import { allowed } from '../../../../app/routes';
import { redactText } from '../../../../lib/redact';
import { UNITS } from '../../../../lib/x13';
import { SectionBody } from '../../config/ConfigView';
import { SECTIONS, type SectionId, sectionOf } from '../../config/sections';
import { viewOf } from '../../config/values';
import { setUnit } from '../../inherit';
import type { EditorModel } from '../model';
import { AfterSave, UnitHead } from '../UnitHead';
import { GroupError, SectionCard } from './controls';

/** The sections whose controls come in Tasks 8c and 8d. */
export const PENDING: readonly SectionId[] = ['protection', 'push', 'transcoder', 'watermark', 'dvr', 'thumbnail'];

const PART_OF_OUTPUTS: ReadonlySet<SectionId> = new Set(['protection', 'push']);
const UNIT_LABEL: Partial<Record<string, string>> = {
  'transcode.renditions': 'Renditions',
  'transcode.audio': 'Audio',
};

/** The stream as it would run after a save of the draft, every unit it knows. */
function effectiveDoc(model: EditorModel): Stream {
  let out: Stream = { name: model.name, ...(model.template === '' ? {} : { template: model.template }) };
  for (const u of UNITS) {
    const e = model.shown(u);
    if (e.known && e.value !== undefined) out = setUnit(out, u, e.value);
  }
  return out;
}

/**
 * A section whose controls are not built yet: its read-only card, as the
 * stream page shows it, from the draft (so an edit made in Advanced (JSON)
 * shows before the save), with its unit marks and its errors.
 */
export function PendingSection({ model, id }: { model: EditorModel; id: SectionId }) {
  const session = useSession();
  const def = SECTIONS.find((s) => s.id === id);
  if (def === undefined) return null;
  const doc = effectiveDoc(model);
  const view = viewOf(id, doc, { status: undefined, failed: [] }, session?.endpoints ?? {});
  const role = session?.role;
  const canOpen = (href: string) => role !== undefined && allowed(href, role);
  const unknown = def.units.find((u) => !model.shown(u).known);
  const v = unknown === undefined ? null : model.unitView(unknown);
  const errs = Object.entries(model.errors).filter(([k]) => sectionOf(k) === id);
  return (
    <SectionCard
      id={id}
      head={
        <div className="unit-heads">
          {def.units.map((u) => (
            <UnitHead
              key={u}
              model={model}
              unit={u}
              part={PART_OF_OUTPUTS.has(id)}
              {...(def.units.length > 1 && UNIT_LABEL[u] !== undefined ? { label: UNIT_LABEL[u] } : {})}
            />
          ))}
        </div>
      }
    >
      {v !== null && v.kind === 'after-save' && unknown !== undefined ? (
        <AfterSave model={model} unit={unknown} undo={v.undo} />
      ) : (
        <div className="editor-pending">
          <SectionBody def={def} view={view} canOpen={canOpen} />
        </div>
      )}
      {errs.map(([k, t]) => (
        <GroupError key={k} text={redactText(t)} />
      ))}
      <p className="text-secondary m-0 mt-2">Edit these in Advanced (JSON) for now.</p>
    </SectionCard>
  );
}
