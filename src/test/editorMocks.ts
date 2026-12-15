import { createElement } from 'react';

/** CodeMirror in jsdom is slow and hard to type into: the JSON editor is a plain textarea in tests. */
export const codeEditor = {
  CodeEditor: (p: { label: string; value: string; onChange(v: string): void }) =>
    createElement('textarea', {
      'aria-label': p.label,
      value: p.value,
      onChange: (e: { target: { value: string } }) => p.onChange(e.target.value),
    }),
};

/** The merge view as two plain boxes, read-only unless onChange is set. */
export const diffView = {
  DiffView: (p: { a: string; b: string; aLabel: string; bLabel: string; onChange?(b: string): void }) =>
    createElement(
      'div',
      null,
      createElement('textarea', { 'aria-label': p.aLabel, readOnly: true, value: p.a }),
      createElement('textarea', {
        'aria-label': p.bLabel,
        value: p.b,
        readOnly: p.onChange === undefined,
        onChange: (e: { target: { value: string } }) => p.onChange?.(e.target.value),
      }),
    ),
};
