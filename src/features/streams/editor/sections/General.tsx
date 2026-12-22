import { useId, useMemo } from 'react';
import { Link } from 'wouter';
import { useStreams } from '../../../../api/queries';
import { parseTags } from '../draft';
import type { EditorModel } from '../model';
import { chars, MAX_DESCRIPTION, MAX_TAG, MAX_TAGS, MAX_TITLE } from '../validate';
import { errAt, SectionCard, SwitchField, TextAreaField, TextField } from './controls';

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

/** "Up to 128 characters, in any script. 12 used." */
const upTo = (max: number, text: string) =>
  `Up to ${max} characters, in any script.${text === '' ? '' : ` ${chars(text)} used.`}`;

/** The title, the description and the tags (server v2.0.1): the stream's own, whatever its template. */
function Texts({ model }: { model: EditorModel }) {
  const d = model.draft;
  const title = d.title ?? '';
  const description = d.description ?? '';
  const tags = d.tags ?? '';
  const parts = parseTags(tags, model.base.tags);
  return (
    <>
      <TextField
        label="Title"
        hint={`${upTo(MAX_TITLE, title)} The name stays the stream's identifier.`}
        error={errAt(model, 'title')}
        ekey="title"
        dir="auto"
        className="editor-text"
        value={title}
        onChange={(v) => model.change('title', { ...d, title: v })}
      />
      <TextAreaField
        label="Description"
        hint={`${upTo(MAX_DESCRIPTION, description)} Line breaks are kept.`}
        error={errAt(model, 'description')}
        ekey="description"
        value={description}
        onChange={(v) => model.change('description', { ...d, description: v })}
      />
      <div>
        <TextField
          label="Tags"
          hint={`Separated by commas: up to ${MAX_TAGS} tags of ${MAX_TAG} characters each. HD and hd are two tags.`}
          error={errAt(model, 'tags')}
          ekey="tags"
          dir="auto"
          className="editor-text"
          value={tags}
          onChange={(v) => model.change('tags', { ...d, tags: v })}
        />
        {parts.length > 0 && (
          <ul className="editor-tags list-unstyled" aria-label="Tags as they are saved">
            {parts.map((t, i) => (
              // A tag may be typed twice until Save refuses it: the position is the identity.
              // biome-ignore lint/suspicious/noArrayIndexKey: see above.
              <li key={i} className="badge" dir="auto">
                {t}
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}

/** General: the name (a new stream's only), the texts for people, the template and Disabled. */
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
        {model.ctx.v201 !== false && <Texts model={model} />}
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
