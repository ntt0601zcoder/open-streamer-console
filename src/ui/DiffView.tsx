import { lazy } from 'react';
import { LazyPart } from './LazyPart';

export interface DiffViewProps {
  /** The left side, read-only: the stored document. */
  a: string;
  /** The right side: yours. Editable when onChange is set. */
  b: string;
  aLabel: string;
  bLabel: string;
  language: 'yaml' | 'json';
  onChange?(b: string): void;
}

// @codemirror/merge loads lazily with CodeMirror (R-CN14's budget).
const Impl = lazy(() => import('./DiffViewImpl'));

/** Two documents side by side with their changes marked, opened at the first change (412 merges, config review). */
export function DiffView(p: DiffViewProps) {
  return (
    <LazyPart what="The comparison" loading="Loading the comparison…">
      <Impl {...p} />
    </LazyPart>
  );
}
