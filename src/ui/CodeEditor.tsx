import type { EditorView } from '@codemirror/view';
import { lazy, Suspense } from 'react';

export interface CodeEditorProps {
  /** The accessible name of the editing area. */
  label: string;
  language: 'yaml' | 'json';
  value: string;
  onChange(v: string): void;
  readOnly?: boolean;
  /** Receives the EditorView once it exists (cursor moves, the syntax tree). */
  onView?(view: EditorView): void;
  /** Offsets in value whose lines are marked as refused (cm-refusedLine), such as a 422's lines. */
  marks?: readonly number[];
}

// CodeMirror loads lazily (R-CN14's budget): only a page that shows an editor fetches it.
const Impl = lazy(() => import('./CodeEditorImpl'));

/** A YAML or JSON editor on CodeMirror. Tab is not captured, so keyboard users can leave it. */
export function CodeEditor(p: CodeEditorProps) {
  return (
    <Suspense fallback={<p className="editor-loading">Loading the editor…</p>}>
      <Impl {...p} />
    </Suspense>
  );
}
