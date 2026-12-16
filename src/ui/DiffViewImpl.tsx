import { MergeView } from '@codemirror/merge';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { basicSetup } from 'codemirror';
import { useEffect, useRef } from 'react';
import { languageOf, look } from './cmTheme';
import type { DiffViewProps } from './DiffView';

export default function DiffViewImpl({ a, b, aLabel, bLabel, language, onChange }: DiffViewProps) {
  const host = useRef<HTMLDivElement>(null);
  const changed = useRef(onChange);
  changed.current = onChange;
  const editable = onChange !== undefined;
  const latestB = useRef(b);
  latestB.current = b;
  const merge = useRef<MergeView | null>(null);

  // Rebuilt when the stored side or the setup changes; b is read at creation and synced below,
  // so typing on the right does not rebuild the view.
  useEffect(() => {
    if (host.current === null) return;
    const common = [basicSetup, languageOf(language), look];
    const mv = new MergeView({
      parent: host.current,
      a: {
        doc: a,
        extensions: [
          ...common,
          EditorState.readOnly.of(true),
          EditorView.editable.of(false),
          // Read-only, so not contenteditable: the tab stop lets a keyboard scroll it (and satisfies axe).
          EditorView.contentAttributes.of({ 'aria-label': aLabel, tabindex: '0' }),
        ],
      },
      b: {
        doc: latestB.current,
        extensions: [
          ...common,
          EditorState.readOnly.of(!editable),
          EditorView.editable.of(editable),
          EditorView.contentAttributes.of({ 'aria-label': bLabel, tabindex: '0' }),
          EditorView.updateListener.of((u) => {
            if (u.docChanged) changed.current?.(u.state.doc.toString());
          }),
        ],
      },
    });
    merge.current = mv;
    // Opened at the first change, so a long document's edit is in view without scrolling.
    const first = mv.chunks[0];
    if (first !== undefined)
      mv.b.dispatch({
        effects: EditorView.scrollIntoView(Math.min(first.fromB, mv.b.state.doc.length), { y: 'center' }),
      });
    return () => {
      mv.destroy();
      merge.current = null;
    };
  }, [a, aLabel, bLabel, language, editable]);

  useEffect(() => {
    const v = merge.current?.b;
    if (v === undefined) return;
    const now = v.state.doc.toString();
    if (now !== b) v.dispatch({ changes: { from: 0, to: now.length, insert: b } });
  }, [b]);

  return (
    <div className="diff">
      <div className="diff-labels" aria-hidden="true">
        <span>{aLabel}</span>
        <span>{bLabel}</span>
      </div>
      <div ref={host} />
    </div>
  );
}
