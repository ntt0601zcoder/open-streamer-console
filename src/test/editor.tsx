import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Stream } from '../api/queries';
import { LeaveGuardHost } from '../app/leaveGuard';
import { fromDoc, toDoc } from '../features/streams/editor/draft';
import { effectiveUnit } from '../features/streams/editor/effective';
import type { EditorModel } from '../features/streams/editor/model';
import { inheritedUnits } from '../features/streams/inherit';
import { StreamEdit } from '../pages/StreamEdit';
import { renderUi, signInAs } from './render';
import { fakeServer, RAW, RESOLVED } from './streamServer';

/**
 * The stream editor's test kit. A test file that uses it mocks CodeEditor
 * and DiffView as plain textareas (vi.mock is per file):
 *
 *   vi.mock('../ui/CodeEditor', () => import('../test/editorMocks').then((m) => m.codeEditor));
 */

/** Opens cam1's editor on the fake server, the leave guard's host beside it. */
export async function openEditor(o: Parameters<typeof fakeServer>[0] = {}, path = '/streams/cam1/edit') {
  await signInAs('editor');
  const srv = fakeServer(o);
  const r = renderUi(
    <>
      <StreamEdit name="cam1" />
      <LeaveGuardHost />
    </>,
    { path },
  );
  await screen.findByRole('heading', { level: 1, name: 'Edit cam1' });
  // The editor is lazy: its first import in a test file can take a while.
  await screen.findByRole('textbox', { name: 'Language tag' }, { timeout: 10_000 });
  return { srv, ...r, u: userEvent.setup() };
}

export const status = () => document.querySelector('p.editor-status') as HTMLElement;
export const reviewRegion = () => screen.getByRole('region', { name: 'Review the save' });
export const findReview = () => screen.findByRole('region', { name: 'Review the save' });
export const jsonBox = () => screen.getByRole('textbox', { name: 'Stream document (JSON)' }) as HTMLTextAreaElement;
export const typeJson = (doc: Stream | string) =>
  fireEvent.change(jsonBox(), { target: { value: typeof doc === 'string' ? doc : JSON.stringify(doc, null, 2) } });

/** Save, then Confirm save in the review. */
export async function saveAndConfirm(u: ReturnType<typeof userEvent.setup>) {
  await u.click(screen.getByRole('button', { name: 'Save' }));
  const r = await findReview();
  await u.click(within(r).getByRole('button', { name: 'Confirm save' }));
  return r;
}

/** A model for a component test: cam1 as stored, nothing edited, every action a spy-free no-op unless given. */
export function testModel(o: Partial<EditorModel> = {}): EditorModel {
  const base = o.base ?? RAW;
  const draft = o.draft ?? fromDoc(base);
  const resolved = 'resolved' in o ? o.resolved : RESOLVED;
  const noop = () => {};
  const m: EditorModel = {
    mode: 'edit',
    name: 'cam1',
    draft,
    base,
    resolved,
    ctx: { isNew: false, base, resolved },
    template: draft.template,
    inherited: resolved === undefined ? [] : inheritedUnits(base, resolved),
    surface: 'form',
    jsonText: '',
    dirty: false,
    busy: false,
    errors: {},
    warnings: {},
    unplaced: [],
    summaryNote: null,
    error: null,
    refusal: null,
    notice: null,
    taken: null,
    review: null,
    restored: false,
    behind: false,
    focus: null,
    change: noop,
    removeRow: noop,
    setJsonText: noop,
    toJson: noop,
    toForm: noop,
    save: noop,
    confirm: noop,
    back: noop,
    keepInheriting: noop,
    discard: noop,
    shown: (u) => effectiveUnit(toDoc(draft, base), { isNew: false, base, resolved }, u),
    view: () => undefined,
    unitView: () => ({ kind: 'controls' }),
    edit: noop,
    resetUnit: noop,
    undoReset: noop,
    edited: new Set(),
    unknown: [],
    unknownInherited: [],
    ...o,
  };
  return m;
}
