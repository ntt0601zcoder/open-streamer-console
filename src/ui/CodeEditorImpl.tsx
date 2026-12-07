import { Annotation, EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { basicSetup } from 'codemirror';
import { useEffect, useRef } from 'react';
import type { CodeEditorProps } from './CodeEditor';
import { languageOf, look } from './cmTheme';

// Marks a change that came from the value prop, so it is not echoed to onChange.
const external = Annotation.define<boolean>();

export default function CodeEditorImpl({
  label,
  language,
  value,
  onChange,
  readOnly = false,
  onView,
}: CodeEditorProps) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const changed = useRef(onChange);
  changed.current = onChange;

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
  }, [value]);

  return <div ref={host} className="editor" />;
}
