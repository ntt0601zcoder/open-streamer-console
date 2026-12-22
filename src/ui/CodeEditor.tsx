import type { EditorView } from '@codemirror/view';
import { lazy } from 'react';
import { LazyPart } from './LazyPart';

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
    <LazyPart what="The editor" loading="Loading the editor…">
      <Impl {...p} />
    </LazyPart>
  );
}
