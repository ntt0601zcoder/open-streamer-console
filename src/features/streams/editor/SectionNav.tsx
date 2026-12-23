import { Icon } from '../../../ui/icons';
import { type SectionId, sectionOf, sectionsFor } from '../config/sections';
import type { EditorModel } from './model';

export type NavId = SectionId | 'advanced';

/** Each section's error count, read from the model's errors (keys with no section count on General). */
export function errorCounts(model: EditorModel): Map<NavId, number> {
  const out = new Map<NavId, number>();
  const add = (id: NavId) => out.set(id, (out.get(id) ?? 0) + 1);
  if (model.surface === 'json') {
    const n = Object.keys(model.errors).length + model.unplaced.length;
    if (n > 0) out.set('advanced', n);
    return out;
  }
  for (const k of Object.keys(model.errors)) add(sectionOf(k) ?? 'general');
  return out;
}

const errText = (n: number) => (n === 1 ? '1 error' : `${n} errors`);

/**
 * The editor's section nav: one item per section and Advanced (JSON),
 * each saying in words when it is edited or has errors. A click jumps to
 * the section's card. In JSON the sections are disabled.
 */
export function SectionNav({
  model,
  current,
  onJump,
}: {
  model: EditorModel;
  current: NavId | null;
  onJump(id: NavId): void;
}) {
  const counts = errorCounts(model);
  const json = model.surface === 'json';
  const items: { id: NavId; title: string }[] = [
    ...sectionsFor(model.ctx.v201 !== false).map((s) => ({ id: s.id as NavId, title: s.title })),
    { id: 'advanced', title: 'Advanced (JSON)' },
  ];
  return (
    <nav aria-label="Sections" className="editor-nav">
      <div className="list-group list-group-transparent">
        {items.map((it) => {
          const n = counts.get(it.id) ?? 0;
          const on = json ? it.id === 'advanced' : current === it.id;
          return (
            <button
              key={it.id}
              type="button"
              className={
                on ? 'list-group-item list-group-item-action active' : 'list-group-item list-group-item-action'
              }
              aria-current={on ? 'true' : undefined}
              disabled={json && it.id !== 'advanced'}
              onClick={() => onJump(it.id)}
            >
              <span className="editor-nav-title">{it.title}</span>
              {it.id !== 'advanced' && model.edited.has(it.id) && (
                <span className="badge editor-nav-badge editor-nav-badge--edited">edited</span>
              )}
              {it.id === 'advanced' && json && model.dirty && (
                <span className="badge editor-nav-badge editor-nav-badge--edited">edited</span>
              )}
              {n > 0 && (
                <span className="badge editor-nav-badge editor-nav-badge--error">
                  <Icon name="warn" size={14} />
                  {errText(n)}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </nav>
  );
}
