import { useId, useMemo } from 'react';
import { Link } from 'wouter';
import { useStreams } from '../../../../api/queries';
import type { EditorModel } from '../model';
import { errAt, SectionCard, SwitchField, TextField } from './controls';

/** The template names streams use, deduped and sorted: the template field's list. */
function useTemplateNames(): string[] {
  const list = useStreams();
  return useMemo(() => {
    const names = new Set<string>();
    for (const s of list.data?.streams ?? []) if ((s.template ?? '') !== '') names.add(s.template ?? '');
    for (const r of list.data?.runtime ?? []) if ((r.template ?? '') !== '') names.add(r.template ?? '');
    return [...names].sort();
  }, [list.data]);
}

/** General: the name (a new stream's only), the template and Disabled. */
export function GeneralSection({ model }: { model: EditorModel }) {
  const d = model.draft;
  const listId = useId();
  const templates = useTemplateNames();
  return (
    <SectionCard id="general">
      <div className="editor-fields">
        {model.mode === 'new' ? (
          <TextField
            label="Name"
            hint="Lower-case letters, digits and hyphens."
            error={errAt(model, 'name')}
            ekey="name"
            mono
            value={d.name}
            onChange={(v) => model.change('name', { ...d, name: v })}
          />
        ) : (
          <p className="field-hint m-0">
            A stream can't be renamed: create one with the new name, then delete this one.
          </p>
        )}
        <TextField
          label="Template"
          hint={
            <>
              The units this stream leaves out come from it. Change it on its own: save, then edit the units it gives.
              The list shows the templates streams use. Config lists them all.{' '}
              <Link href="/config?tab=templates">Open Config</Link>
            </>
          }
          error={errAt(model, 'template')}
          ekey="template"
          mono
          list={listId}
          value={d.template}
          onChange={(v) => model.change('template', { ...d, template: v })}
        />
        <datalist id={listId}>
          {templates.map((t) => (
            <option key={t} value={t} />
          ))}
        </datalist>
        <SwitchField
          label="Disabled: kept in the config, not running"
          hint="A disabled stream is not checked against this server (listeners, transcoder, assets) until it is enabled, and Enable can then refuse it."
          error={errAt(model, 'disabled')}
          ekey="disabled"
          checked={d.disabled}
          onChange={(v) => model.change('disabled', { ...d, disabled: v })}
        />
      </div>
    </SectionCard>
  );
}
