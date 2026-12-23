import { useEffect, useRef, useState } from 'react';
import { Button } from '../../../../ui/Button';
import { type InputRow, newRowId } from '../draft';
import { HeadersEditor } from '../HeadersEditor';
import type { EditorModel } from '../model';
import { AfterSave, UnitHead } from '../UnitHead';
import { errAt, GroupError, SectionCard, TextField, WarnNote } from './controls';

const URL_HINT =
  'Parts that end in xxxxx are kept as stored: leave them as they are. Change anything else in this URL and type the secret again.';

const emptyRow = (): InputRow => ({ id: newRowId(), url: '', timeout: '', program: '', pids: '', headers: [] });

/** The facts the closed Advanced options show: names and counts only, never a header's value. */
export function advancedFacts(r: InputRow): string {
  const parts: string[] = [];
  if (r.program !== '' && r.program !== '0') parts.push(`Program ${r.program}`);
  if (r.pids !== '') {
    const n = r.pids.split(',').filter((p) => p.trim() !== '').length;
    parts.push(n === 1 ? '1 PID' : `${n} PIDs`);
  }
  if (r.headers.length > 0) parts.push(r.headers.length === 1 ? '1 header' : `${r.headers.length} headers`);
  return parts.join(', ');
}

const httpUrl = (u: string) => /^https?:/i.test(u.trim());

/**
 * A row's advanced options in a details element, keyed with the row so its
 * open state moves with it. It opens by itself when a Save puts an error
 * inside it; a summary line opens it before focusing its control.
 */
function AdvancedOptions({ model, row, index }: { model: EditorModel; row: InputRow; index: number }) {
  const ref = useRef<HTMLDetailsElement>(null);
  const k = `inputs.@${row.id}`;
  const set = (key: string, f: (r: InputRow) => InputRow) =>
    model.edit<InputRow[]>(key, 'inputs', (cur) => (cur ?? []).map((x) => (x.id === row.id ? f(x) : x)));
  const inside = Object.keys(model.errors).some(
    (e) => /^\.(program|pids|headers)(\.|$)/.test(e.slice(k.length)) && e.startsWith(k),
  );
  useEffect(() => {
    if (inside && ref.current !== null) ref.current.open = true;
  }, [inside]);
  const facts = advancedFacts(row);
  const headers = httpUrl(row.url) || row.headers.length > 0;
  return (
    <details className="editor-adv" ref={ref}>
      <summary>
        <span>{`Advanced options for input ${index + 1}`}</span>
        {facts !== '' && <span className="editor-adv-facts">{facts}</span>}
      </summary>
      <div className="editor-adv-body">
        <div className="editor-adv-fields">
          <TextField
            label="MPEG-TS program"
            hint="Empty or 0: the first program. MPEG-TS inputs only (udp, srt, http, https, a .ts file)."
            error={errAt(model, `${k}.program`)}
            ekey={`${k}.program`}
            numeric
            className="editor-num"
            value={row.program}
            onChange={(program) => set(`${k}.program`, (x) => ({ ...x, program }))}
          />
          <TextField
            label="PIDs to keep"
            hint="Empty: every PID of the program. A comma list, such as 256, 257."
            error={errAt(model, `${k}.pids`)}
            ekey={`${k}.pids`}
            mono
            className="editor-short"
            value={row.pids}
            onChange={(pids) => set(`${k}.pids`, (x) => ({ ...x, pids }))}
          />
        </div>
        {headers ? (
          <HeadersEditor model={model} input={row} index={index} />
        ) : (
          <p className="field-hint m-0">Headers are sent to http and https inputs only.</p>
        )}
      </div>
    </details>
  );
}

/**
 * Inputs: one row per input, in priority order, keyed by its row id. Move
 * up, Move down and Remove act at once (they are choices, not typing);
 * Add input is never disabled, since the limit is a Save check. After a
 * move, focus stays on the moved row's button, or on its other move button
 * at an end; after a remove, on the next row's URL, or Add input.
 */
export function InputsSection({ model }: { model: EditorModel }) {
  const v = model.unitView('inputs');
  const rows = model.view<InputRow[]>('inputs') ?? [];
  const [focusNext, setFocusNext] = useState<string | null>(null);

  useEffect(() => {
    if (focusNext === null) return;
    const el = document.querySelector<HTMLElement>(focusNext);
    el?.focus();
    setFocusNext(null);
  }, [focusNext]);

  const set = (key: string, f: (list: InputRow[]) => InputRow[]) =>
    model.edit<InputRow[]>(key, 'inputs', (cur) => f([...(cur ?? [])]));

  const move = (i: number, by: -1 | 1) => {
    const j = i + by;
    const row = rows[i];
    if (row === undefined || j < 0 || j >= rows.length) return;
    set('inputs', (list) => {
      const [r] = list.splice(i, 1);
      if (r !== undefined) list.splice(j, 0, r);
      return list;
    });
    const atEnd = j === 0 || j === rows.length - 1;
    const dir = (by === -1) !== atEnd ? 'up' : 'down';
    setFocusNext(`[data-row="${row.id}"] [data-move="${dir}"]`);
  };

  const remove = (i: number) => {
    const row = rows[i];
    if (row === undefined) return;
    const next = rows[i + 1];
    const list = rows.filter((_, k) => k !== i);
    model.removeRow(`inputs.@${row.id}`, setInputs(model, list));
    setFocusNext(next === undefined ? '[data-add="inputs"]' : `[data-ekey="inputs.@${next.id}.url"]`);
  };

  const add = () => {
    const r = emptyRow();
    set('inputs', (list) => [...list, r]);
    setFocusNext(`[data-ekey="inputs.@${r.id}.url"]`);
  };

  return (
    <SectionCard id="inputs" head={<UnitHead model={model} unit="inputs" />}>
      {v.kind === 'after-save' ? (
        <AfterSave model={model} unit="inputs" undo={v.undo} />
      ) : (
        <>
          <p className="field-hint">By priority: the first is used while it works.</p>
          {rows.length === 0 && (
            <p className="text-secondary">
              {model.mode === 'edit' && model.inherited.includes('inputs') && model.template !== ''
                ? `No inputs of its own: it uses ${model.template}'s inputs. Add one to write them here.`
                : 'No inputs yet. Add one, or choose a template that has them.'}
            </p>
          )}
          <ol className="editor-rows list-unstyled">
            {rows.map((r, i) => {
              const k = `inputs.@${r.id}`;
              return (
                <li key={r.id} className="editor-row" data-row={r.id}>
                  <div className="editor-row-head">
                    <span className="editor-row-title">{`Input ${i + 1}`}</span>
                    <div className="btn-list">
                      <Button
                        size="sm"
                        variant="quiet"
                        iconOnly
                        icon="arrow-up"
                        aria-label={`Move input ${i + 1} up`}
                        data-move="up"
                        disabled={i === 0}
                        onClick={() => move(i, -1)}
                      />
                      <Button
                        size="sm"
                        variant="quiet"
                        iconOnly
                        icon="arrow-down"
                        aria-label={`Move input ${i + 1} down`}
                        data-move="down"
                        disabled={i === rows.length - 1}
                        onClick={() => move(i, 1)}
                      />
                      <Button
                        size="sm"
                        variant="quiet"
                        iconOnly
                        icon="trash"
                        aria-label={`Remove input ${i + 1}`}
                        onClick={() => remove(i)}
                      />
                    </div>
                  </div>
                  <div className="editor-row-body">
                    <TextField
                      label={`Input ${i + 1} URL`}
                      hint={URL_HINT}
                      error={errAt(model, `${k}.url`) ?? errAt(model, k)}
                      ekey={`${k}.url`}
                      mono
                      className="editor-url"
                      value={r.url}
                      onChange={(url) =>
                        set(`${k}.url`, (list) => list.map((x) => (x.id === r.id ? { ...x, url } : x)))
                      }
                    />
                    <WarnNote text={model.warnings[`${k}.url`]} />
                    <TextField
                      label="Start limit (s)"
                      hint="Empty or 0: 10 s"
                      error={errAt(model, `${k}.timeout_sec`)}
                      ekey={`${k}.timeout_sec`}
                      numeric
                      className="editor-num"
                      value={r.timeout}
                      onChange={(timeout) =>
                        set(`${k}.timeout_sec`, (list) => list.map((x) => (x.id === r.id ? { ...x, timeout } : x)))
                      }
                    />
                    <AdvancedOptions model={model} row={r} index={i} />
                  </div>
                </li>
              );
            })}
          </ol>
          <GroupError text={errAt(model, 'inputs')} />
          <Button icon="plus" data-add="inputs" data-ekey="inputs" onClick={add}>
            Add input
          </Button>
        </>
      )}
    </SectionCard>
  );
}

/** The draft with inputs set to list, seeding nothing: a remove acts on the rows shown. */
function setInputs(model: EditorModel, list: InputRow[]) {
  return { ...model.draft, inputs: list };
}
