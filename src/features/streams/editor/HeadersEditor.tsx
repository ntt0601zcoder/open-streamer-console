import { useEffect, useState } from 'react';
import { Button } from '../../../ui/Button';
import { SecretField } from '../../../ui/SecretField';
import { type HeaderRow, type InputRow, newRowId } from './draft';
import { storedHeader } from './effective';
import type { EditorModel } from './model';
import { errAt, GroupError, TextField } from './sections/controls';

/** The list's hint, under its rows (inventory 2.5, Inputs). */
export const HEADERS_HINT = "Sent only to this URL's host and port.";
export const HEADERS_WRITE_ONLY = 'Values are write-only: a stored one shows as xxxxx.';

/**
 * One input's HTTP headers, as rows the user types freely: an empty,
 * repeated or half-typed name is held as it is, and two rows never merge
 * (Save checks them). Each value is a SecretField: a stored one shows
 * xxxxx with Replace, and Keep is offered while the input's URL and the
 * row's name are the ones a stored input holds (storedHeader). A row
 * renamed, or an input whose URL changed, keeps its xxxxx on screen; Save
 * refuses a mask the server would refuse.
 */
export function HeadersEditor({ model, input, index }: { model: EditorModel; input: InputRow; index: number }) {
  const [focusNext, setFocusNext] = useState<string | null>(null);
  const k = `inputs.@${input.id}`;

  useEffect(() => {
    if (focusNext === null) return;
    document.querySelector<HTMLElement>(focusNext)?.focus();
    setFocusNext(null);
  }, [focusNext]);

  const setHeaders = (key: string, f: (hs: HeaderRow[]) => HeaderRow[]) =>
    model.edit<InputRow[]>(key, 'inputs', (cur) =>
      (cur ?? []).map((r) => (r.id === input.id ? { ...r, headers: f(r.headers) } : r)),
    );
  const setRow = (h: HeaderRow, field: 'name' | 'value', v: string) =>
    setHeaders(`${k}.headers.@${h.id}.${field}`, (hs) => hs.map((x) => (x.id === h.id ? { ...x, [field]: v } : x)));

  const add = () => {
    const h: HeaderRow = { id: newRowId(), name: '', value: '' };
    setHeaders(`${k}.headers`, (hs) => [...hs, h]);
    setFocusNext(`[data-ekey="${k}.headers.@${h.id}.name"]`);
  };

  const remove = (i: number) => {
    const h = input.headers[i];
    if (h === undefined) return;
    const next = input.headers[i + 1];
    const rows = (model.view<InputRow[]>('inputs') ?? []).map((r) =>
      r.id === input.id ? { ...r, headers: r.headers.filter((x) => x.id !== h.id) } : r,
    );
    model.removeRow(`${k}.headers.@${h.id}`, { ...model.draft, inputs: rows });
    setFocusNext(next === undefined ? `[data-add="${k}.headers"]` : `[data-ekey="${k}.headers.@${next.id}.name"]`);
  };

  // A 422 on a header no row holds by that name (inputs.@r3.headers.Host), under the list.
  const stray = Object.entries(model.errors).filter(
    ([key]) => key.startsWith(`${k}.headers.`) && !/^inputs\.@[^.]+\.headers\.@[^.]+\.(name|value)$/.test(key),
  );

  return (
    <fieldset className="editor-headers" aria-label={`Headers of input ${index + 1}`}>
      <legend className="editor-sub-title">Headers</legend>
      {input.headers.length > 0 && (
        <div className="editor-header-cols" aria-hidden="true">
          <span>Name</span>
          <span>Value</span>
        </div>
      )}
      {input.headers.length > 0 && (
        <ol className="editor-header-rows list-unstyled m-0">
          {input.headers.map((h, i) => {
            const hk = `${k}.headers.@${h.id}`;
            return (
              <li key={h.id}>
                <fieldset className="editor-header-row">
                  <legend className="visually-hidden">{`Header ${i + 1}`}</legend>
                  <TextField
                    label={`Header name ${i + 1}`}
                    error={errAt(model, `${hk}.name`)}
                    ekey={`${hk}.name`}
                    mono
                    value={h.name}
                    onChange={(v) => setRow(h, 'name', v)}
                  />
                  <SecretField
                    label={`Value of header ${i + 1}`}
                    value={h.value}
                    stored={storedHeader(model.ctx, input.url, h.name)}
                    error={errAt(model, `${hk}.value`)}
                    ekey={`${hk}.value`}
                    onChange={(v) => setRow(h, 'value', v)}
                  />
                  <Button
                    size="sm"
                    variant="quiet"
                    iconOnly
                    icon="trash"
                    className="editor-header-remove"
                    aria-label={`Remove header ${i + 1}`}
                    onClick={() => remove(i)}
                  />
                </fieldset>
              </li>
            );
          })}
        </ol>
      )}
      <p className="field-hint m-0">
        {HEADERS_HINT} {HEADERS_WRITE_ONLY}
      </p>
      <GroupError text={errAt(model, `${k}.headers`)} />
      {stray.map(([key]) => (
        <GroupError key={key} text={errAt(model, key)} />
      ))}
      <div>
        <Button size="sm" icon="plus" data-add={`${k}.headers`} onClick={add}>
          Add header
        </Button>
      </div>
    </fieldset>
  );
}
