import type { Ref } from 'react';
import { redactText } from '../../../lib/redact';
import { SECTIONS, sectionOf } from '../config/sections';
import { hasControl, labelOf, orderOf } from './fields';
import type { EditorModel } from './model';

const cmp = (a: [number, number, number], b: [number, number, number]) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];

/** The error lines in section order, then row, then field. */
export function summaryLines(model: EditorModel) {
  const keys = Object.keys(model.errors).sort((a, b) => cmp(orderOf(a, model.draft), orderOf(b, model.draft)));
  return keys.map((key) => {
    const sec = sectionOf(key);
    const title = SECTIONS.find((s) => s.id === sec)?.title ?? 'Stream';
    const text = `${title}: ${labelOf(key, model.draft)}: ${redactText(model.errors[key] ?? '')}`;
    const linked = model.surface === 'form' && hasControl(key, model.mode === 'new');
    return { key, text, linked };
  });
}

/**
 * What a refused Save, or a 422, left to fix: one line per error, in
 * section order. A line whose control is on the page is a button that
 * focuses it; any other (a field built later, an error in JSON, an error
 * no field takes) is plain text.
 */
export function ErrorSummary({
  model,
  onJump,
  ref,
}: {
  model: EditorModel;
  onJump(key: string): void;
  ref?: Ref<HTMLDivElement>;
}) {
  const lines = summaryLines(model);
  const count = lines.length + model.unplaced.length;
  if (count === 0) return null;
  return (
    <div className="alert alert-danger editor-summary" tabIndex={-1} ref={ref}>
      <h2 className="alert-heading h4">
        {count === 1 ? '1 problem to fix before saving' : `${count} problems to fix before saving`}
      </h2>
      {model.summaryNote !== null && <p>{model.summaryNote}</p>}
      <ul className="m-0">
        {lines.map((l) => (
          <li key={l.key}>
            {l.linked ? (
              <button type="button" className="btn btn-link p-0 text-start" onClick={() => onJump(l.key)}>
                {l.text}
              </button>
            ) : (
              l.text
            )}
          </li>
        ))}
        {model.unplaced.map((u) => (
          <li key={u}>{redactText(u)}</li>
        ))}
      </ul>
    </div>
  );
}
