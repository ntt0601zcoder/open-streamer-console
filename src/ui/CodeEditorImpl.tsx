import { Annotation, EditorState, RangeSetBuilder, StateEffect, StateField } from '@codemirror/state';
import { Decoration, type DecorationSet, EditorView } from '@codemirror/view';
import { basicSetup } from 'codemirror';
import { useEffect, useRef } from 'react';
import type { CodeEditorProps } from './CodeEditor';
import { languageOf, look } from './cmTheme';

// Marks a change that came from the value prop, so it is not echoed to onChange.
const external = Annotation.define<boolean>();

// The refused lines (the marks prop): set whole by an effect, mapped through edits in between.
const setMarks = StateEffect.define<readonly number[]>();
const refused = Decoration.line({ class: 'cm-refusedLine' });

function decorate(state: EditorState, marks: readonly number[]): DecorationSet {
  const starts = new Set<number>();
  for (const at of marks) if (at >= 0 && at <= state.doc.length) starts.add(state.doc.lineAt(at).from);
  const b = new RangeSetBuilder<Decoration>();
  for (const from of [...starts].sort((x, y) => x - y)) b.add(from, from, refused);
  return b.finish();
}

const marksField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(deco, tr) {
    let next = deco.map(tr.changes);
    for (const e of tr.effects) if (e.is(setMarks)) next = decorate(tr.state, e.value);
    return next;
  },
  provide: (f) => EditorView.decorations.from(f),
});

export default function CodeEditorImpl({
  label,
  language,
  value,
  onChange,
  readOnly = false,
  onView,
  marks,
}: CodeEditorProps) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const changed = useRef(onChange);
  changed.current = onChange;
  const latestMarks = useRef(marks);
  latestMarks.current = marks;

  // The view is built once per language and mode; value changes are dispatched below.
  // biome-ignore lint/correctness/useExhaustiveDependencies: value and onView are read at creation only.
  useEffect(() => {
    if (host.current === null) return;
    const v = new EditorView({
      parent: host.current,
      state: EditorState.create({
        doc: value,
        extensions: [
          basicSetup,
          languageOf(language),
          look,
          marksField,
          EditorState.readOnly.of(readOnly),
          EditorView.editable.of(!readOnly),
          // An explicit tab stop: CodeMirror's scroller is tabindex -1, and axe's scrollable-region
          // rule counts no contenteditable as focusable content (Task 18's a11y check).
          EditorView.contentAttributes.of({ 'aria-label': label, tabindex: '0' }),
          EditorView.updateListener.of((u) => {
            if (u.docChanged && !u.transactions.some((t) => t.annotation(external))) {
              changed.current(u.state.doc.toString());
            }
          }),
        ],
      }),
    });
    view.current = v;
    onView?.(v);
    return () => {
      v.destroy();
      view.current = null;
    };
  }, [language, readOnly, label]);

  useEffect(() => {
    const v = view.current;
    if (v === null) return;
    const now = v.state.doc.toString();
    if (now !== value) {
      v.dispatch({ changes: { from: 0, to: now.length, insert: value }, annotations: external.of(true) });
    }
    // The marks are offsets in this value: set them again once it is in the view.
    v.dispatch({ effects: setMarks.of(latestMarks.current ?? []) });
  }, [value]);

  useEffect(() => {
    view.current?.dispatch({ effects: setMarks.of(marks ?? []) });
  }, [marks]);

  return <div ref={host} className="editor" />;
}
