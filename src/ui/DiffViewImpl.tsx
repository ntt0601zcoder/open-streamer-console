import { getChunks, MergeView, unifiedMergeView } from '@codemirror/merge';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { basicSetup } from 'codemirror';
import { useEffect, useRef, useState } from 'react';
import { languageOf, look } from './cmTheme';
import type { DiffViewProps } from './DiffView';

/** Below Tabler's sm a phone has no room for two columns of code: one unified view instead. */
const NARROW = '(max-width: 575.98px)';

const query = () => (typeof matchMedia === 'function' ? matchMedia(NARROW) : null);

/** Whether the screen is a phone's width, following changes (a turned phone, a resized window). */
function useNarrow(): boolean {
  const [narrow, setNarrow] = useState(() => query()?.matches ?? false);
  useEffect(() => {
    const q = query();
    if (q === null) return;
    const on = () => setNarrow(q.matches);
    q.addEventListener('change', on);
    return () => q.removeEventListener('change', on);
  }, []);
  return narrow;
}

export default function DiffViewImpl({ a, b, aLabel, bLabel, language, onChange }: DiffViewProps) {
  const narrow = useNarrow();
  const host = useRef<HTMLDivElement>(null);
  const changed = useRef(onChange);
  changed.current = onChange;
  const editable = onChange !== undefined;
  const latestB = useRef(b);
  latestB.current = b;
  /** The view showing b: the right side of the merge view, or the one unified view. */
  const bView = useRef<EditorView | null>(null);

  // Rebuilt when the stored side or the setup changes; b is read at creation and synced below,
  // so typing on the right does not rebuild the view.
  useEffect(() => {
    if (host.current === null) return;
    const common = [basicSetup, languageOf(language), look];
    if (narrow) {
      // Yours, with the stored side's removed lines drawn in place (no accept/reject buttons).
      const view = new EditorView({
        parent: host.current,
        doc: latestB.current,
        extensions: [
          ...common,
          unifiedMergeView({ original: a, mergeControls: false }),
          EditorState.readOnly.of(!editable),
          EditorView.editable.of(editable),
          EditorView.contentAttributes.of({ 'aria-label': `${bLabel}, against ${aLabel}`, tabindex: '0' }),
          EditorView.updateListener.of((u) => {
            if (u.docChanged) changed.current?.(u.state.doc.toString());
          }),
        ],
      });
      bView.current = view;
      // Opened at the first change, as the two-column view below.
      const c = getChunks(view.state)?.chunks[0];
      if (c !== undefined)
        view.dispatch({
          effects: EditorView.scrollIntoView(Math.min(c.fromB, view.state.doc.length), { y: 'center' }),
        });
      return () => {
        view.destroy();
        bView.current = null;
      };
    }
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
    bView.current = mv.b;
    // Opened at the first change, so a long document's edit is in view without scrolling.
    const first = mv.chunks[0];
    if (first !== undefined)
      mv.b.dispatch({
        effects: EditorView.scrollIntoView(Math.min(first.fromB, mv.b.state.doc.length), { y: 'center' }),
      });
    return () => {
      mv.destroy();
      bView.current = null;
    };
  }, [a, aLabel, bLabel, language, editable, narrow]);

  useEffect(() => {
    const v = bView.current;
    if (v === null) return;
    const now = v.state.doc.toString();
    if (now !== b) v.dispatch({ changes: { from: 0, to: now.length, insert: b } });
  }, [b]);

  return (
    <div className={narrow ? 'diff diff-unified' : 'diff'}>
      {narrow ? (
        // One view: a legend in one row, each word after a swatch of its change colour.
        <div className="diff-labels diff-legend" aria-hidden="true">
          <span>
            <span className="diff-swatch diff-swatch-del" />
            {aLabel}: removed
          </span>
          <span>
            <span className="diff-swatch diff-swatch-add" />
            {bLabel}: added
          </span>
        </div>
      ) : (
        <div className="diff-labels" aria-hidden="true">
          <span>{aLabel}</span>
          <span>{bLabel}</span>
        </div>
      )}
      <div ref={host} />
    </div>
  );
}
