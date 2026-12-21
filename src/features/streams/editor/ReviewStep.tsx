import { type ReactNode, type Ref, useId } from 'react';
import { Button } from '../../../ui/Button';
import { Card } from '../../../ui/Card';
import { DiffView } from '../../../ui/DiffView';
import { Icon } from '../../../ui/icons';
import { SECTIONS } from '../config/sections';
import { stopInheritingText } from '../inherit';
import type { EditorModel } from './model';
import { EFFECTS_NOTE, prettyDoc, reviewDoc } from './review';

export const BEHIND_NOTE =
  'This stream was saved elsewhere after you began. Saving shows both versions so you can choose.';

const sectionTitle = (id: string) => SECTIONS.find((s) => s.id === id)?.title ?? id;

/**
 * Save's second step (the user's model of 2026-12-15, as in v1): what
 * changes, what should happen, the inheritance it touches, the warnings,
 * and the stored document against the one to be sent. Nothing is sent
 * until Confirm save. No typed secret is shown anywhere in it: both sides
 * of the diff and every line go through reviewDoc's rules.
 */
export function ReviewStep({ model, titleRef }: { model: EditorModel; titleRef?: Ref<HTMLHeadingElement> }) {
  const r = model.review;
  if (r === null) return null;
  const isNew = model.mode === 'new';
  const checks = [...r.warnings, ...r.notes];
  const confirm = isNew ? 'Create stream' : 'Confirm save';
  return (
    <Card
      id="editor-review"
      title={isNew ? 'Review the new stream' : 'Review the save'}
      className="editor-card editor-review"
      focusableTitle
      {...(titleRef === undefined ? {} : { titleRef })}
    >
      <p className="editor-review-lede">{`Nothing is sent until you press ${confirm}.`}</p>
      {r.behind && (
        <p className="editor-warn">
          <Icon name="warn" size={16} />
          {BEHIND_NOTE}
        </p>
      )}

      <div className="editor-review-grid">
        <Block title="What changes">
          {r.lines.length === 0 ? (
            <p className="text-secondary">No field changes.</p>
          ) : (
            r.lines.map((s) => (
              <div key={s.section} className="editor-review-section">
                <h4 className="editor-review-sec">{sectionTitle(s.section)}</h4>
                <ul>
                  {s.lines.map((l) => (
                    <li key={l}>{l}</li>
                  ))}
                </ul>
              </div>
            ))
          )}
        </Block>

        <Block title="What should happen">
          <ul>
            {r.effects.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
          <p className="text-secondary">{EFFECTS_NOTE}</p>
        </Block>
      </div>

      {(r.templateLines !== null || r.inherit !== null) && (
        <Block title="Inheritance">
          {r.templateLines?.map((l) => (
            <p key={l}>{l}</p>
          ))}
          {r.inherit?.units.map((u) => (
            <div key={u} className="editor-inherit">
              <p className="m-0">{stopInheritingText(u, r.inherit?.template ?? '')}</p>
              {u === 'outputs' &&
                r.inherit?.lost.map((l) => (
                  <p key={l} className="editor-warn m-0">
                    <Icon name="warn" size={16} />
                    {l}
                  </p>
                ))}
              <Button size="sm" onClick={() => model.keepInheriting(u)}>
                {`Keep inheriting ${u}`}
              </Button>
            </div>
          ))}
        </Block>
      )}

      {checks.length > 0 && (
        <Block title="Check these">
          <ul>
            {checks.map((w) => (
              <li key={w} className="editor-warn">
                <Icon name="warn" size={16} />
                {w}
              </li>
            ))}
          </ul>
        </Block>
      )}

      <Block title="The document">
        <DiffView
          a={prettyDoc(reviewDoc(r.before ?? {}, r.known))}
          b={prettyDoc(reviewDoc(r.doc, r.known))}
          aLabel={isNew ? 'Nothing yet' : 'Stored'}
          bLabel={isNew ? 'To be created' : 'To be saved'}
          language="json"
        />
      </Block>

      <div className="btn-list editor-review-actions">
        <Button variant="primary" busy={model.busy} onClick={model.confirm}>
          {model.busy ? (isNew ? 'Creating…' : 'Saving…') : confirm}
        </Button>
        <Button variant="quiet" onClick={model.back}>
          Back to edit
        </Button>
      </div>
    </Card>
  );
}

/** One part of the review: a region named by its heading. */
function Block({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section className="editor-review-block" aria-labelledby={id}>
      <h3 className="h4" id={id}>
        {title}
      </h3>
      {children}
    </section>
  );
}
