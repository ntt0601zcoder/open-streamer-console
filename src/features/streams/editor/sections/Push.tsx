import { useEffect, useState } from 'react';
import { type Status, useStatus } from '../../../../api/queries';
import { redactText } from '../../../../lib/redact';
import { Button } from '../../../../ui/Button';
import { formatCount } from '../../../../ui/format';
import { matchPushes } from '../../config/values';
import { newRowId, OUTPUTS_OFF, type OutputsDraft, type PushRow } from '../draft';
import type { EditorModel } from '../model';
import { AfterSave, UnitHead } from '../UnitHead';
import { errAt, GroupError, SectionCard, TextField, WarnNote } from './controls';

export const PUSH_HINT =
  "The part ending in xxxxx (the stream key, shown by its first two characters) is kept as stored: leave it as it is. Change anything else in this URL and type the key again. Removing one of two destinations that show the same URL needs the other's key typed again.";

const plural = (n: number, one: string, many: string) => `${formatCount(n)} ${n === 1 ? one : many}`;

/** Each row's live state in words, matched as the stream page matches it (in order among equal redacted forms). */
function liveWords(rows: readonly PushRow[], status: Status | undefined): (string | null)[] {
  if (status === undefined) return rows.map(() => null);
  return matchPushes(
    rows.map((r) => ({ url: r.url })),
    status.pushes ?? [],
  )
    .slice(0, rows.length)
    .map((m) => {
      if (m.live === undefined) return 'Now: not running';
      const state = m.live.state === '' ? 'not running' : m.live.state;
      const err = m.live.last_error ?? '';
      return `Now: ${state} · ${plural(m.live.connects, 'connect', 'connects')} · ${plural(m.live.failures, 'failure', 'failures')}${err === '' ? '' : `. Last error: ${redactText(err)}`}`;
    });
}

/**
 * Push destinations, part of the outputs unit: one URL per row, Remove,
 * and Add push destination, never disabled (the limit is a Save check). A
 * stored stream key shows by its first two characters, then xxxxx, and
 * stays stored while that part is left as it is. Each row shows its live
 * state, read-only.
 */
export function PushSection({ model }: { model: EditorModel }) {
  const v = model.unitView('outputs');
  const o = model.view<OutputsDraft>('outputs') ?? OUTPUTS_OFF;
  const rows = o.push;
  const [focusNext, setFocusNext] = useState<string | null>(null);

  useEffect(() => {
    if (focusNext === null) return;
    document.querySelector<HTMLElement>(focusNext)?.focus();
    setFocusNext(null);
  }, [focusNext]);

  const set = (key: string, f: (list: PushRow[]) => PushRow[]) =>
    model.edit<OutputsDraft>(key, 'outputs', (cur) => {
      const x = cur ?? OUTPUTS_OFF;
      return { ...x, push: f([...x.push]) };
    });

  const add = () => {
    const r: PushRow = { id: newRowId(), url: '' };
    set('outputs.push', (list) => [...list, r]);
    setFocusNext(`[data-ekey="outputs.push.@${r.id}.url"]`);
  };

  const remove = (i: number) => {
    const row = rows[i];
    if (row === undefined) return;
    const next = rows[i + 1];
    model.removeRow(`outputs.push.@${row.id}`, {
      ...model.draft,
      outputs: { ...o, push: rows.filter((_, k) => k !== i) },
    });
    setFocusNext(next === undefined ? '[data-add="push"]' : `[data-ekey="outputs.push.@${next.id}.url"]`);
  };

  const props = { model, rows, onRemove: remove, onAdd: add, set };
  return (
    <SectionCard id="push" head={<UnitHead model={model} unit="outputs" part />}>
      {v.kind === 'after-save' ? (
        <AfterSave model={model} unit="outputs" undo={false} />
      ) : model.mode === 'edit' ? (
        <LiveRows {...props} />
      ) : (
        <PushRows {...props} live={[]} />
      )}
    </SectionCard>
  );
}

interface RowsProps {
  model: EditorModel;
  rows: PushRow[];
  onRemove(i: number): void;
  onAdd(): void;
  set(key: string, f: (list: PushRow[]) => PushRow[]): void;
}

/** The rows of a stored stream, with each one's live state from its status. */
function LiveRows(p: RowsProps) {
  const status = useStatus(p.model.name).data;
  return <PushRows {...p} live={liveWords(p.rows, status)} />;
}

function PushRows({ model, rows, onRemove, onAdd, set, live }: RowsProps & { live: readonly (string | null)[] }) {
  return (
    <>
      <p className="field-hint m-0">The server pushes the stream to each of these, RTMP or RTMPS.</p>
      {rows.length === 0 && <p className="text-secondary m-0">No push destinations.</p>}
      {rows.length > 0 && (
        <ol className="editor-rows list-unstyled">
          {rows.map((r, i) => {
            const k = `outputs.push.@${r.id}`;
            return (
              <li key={r.id} className="editor-row" data-row={r.id}>
                <div className="editor-row-head">
                  <span className="editor-row-title">{`Push ${i + 1}`}</span>
                  <Button
                    size="sm"
                    variant="quiet"
                    iconOnly
                    icon="trash"
                    aria-label={`Remove push ${i + 1}`}
                    onClick={() => onRemove(i)}
                  />
                </div>
                <TextField
                  label={`Push ${i + 1} URL`}
                  error={errAt(model, `${k}.url`) ?? errAt(model, k)}
                  ekey={`${k}.url`}
                  mono
                  className="editor-url"
                  value={r.url}
                  onChange={(url) => set(`${k}.url`, (list) => list.map((x) => (x.id === r.id ? { ...x, url } : x)))}
                />
                <WarnNote text={model.warnings[`${k}.url`]} />
                {live[i] != null && <p className="editor-live m-0">{live[i]}</p>}
              </li>
            );
          })}
        </ol>
      )}
      <p className="field-hint m-0">{PUSH_HINT}</p>
      <GroupError text={errAt(model, 'outputs.push')} />
      <div>
        <Button icon="plus" data-add="push" data-ekey="outputs.push" onClick={onAdd}>
          Add push destination
        </Button>
      </div>
    </>
  );
}
