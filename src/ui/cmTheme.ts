import { json } from '@codemirror/lang-json';
import { yaml } from '@codemirror/lang-yaml';
import { defaultHighlightStyle, HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import type { Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';

/**
 * CodeMirror in the console's tokens, so the editor follows the theme
 * (R-CN15) with AA contrast (R-CN16). Loaded only with the lazy editor.
 */

// The default style's colours, mapped to the code tokens of tokens.css.
// Reusing its tag list keeps @lezer/highlight out of our imports (R5-5).
const COLOURS: Record<string, string> = {
  '#708': 'var(--signal)',
  '#219': 'var(--code-atom)',
  '#164': 'var(--code-number)',
  '#a11': 'var(--code-string)',
  '#e40': 'var(--code-string)',
  '#00f': 'var(--ink)',
  '#30a': 'var(--ink)',
  '#085': 'var(--code-atom)',
  '#167': 'var(--code-atom)',
  '#256': 'var(--code-atom)',
  '#00c': 'var(--code-key)',
  '#940': 'var(--muted)',
  '#f00': 'var(--tally)',
  '#404740': 'var(--muted)',
};

export const highlight = HighlightStyle.define(
  defaultHighlightStyle.specs.map((s) =>
    typeof s.color === 'string' ? { ...s, color: COLOURS[s.color] ?? 'var(--ink)' } : s,
  ),
);

export const theme = EditorView.theme({
  '&': {
    color: 'var(--ink)',
    backgroundColor: 'var(--surface)',
    fontSize: 'var(--fs-14)',
    border: '1px solid var(--off)',
    borderRadius: 'var(--radius)',
  },
  '&.cm-focused': {
    outline: 'var(--focus-width) solid var(--signal)',
    outlineOffset: 'var(--focus-offset)',
  },
  '.cm-scroller': { fontFamily: 'var(--mono)', lineHeight: '1.5' },
  '.cm-content': { caretColor: 'var(--ink)' },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--ink)' },
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, ::selection': {
    backgroundColor: 'var(--selection)',
  },
  '.cm-gutters': {
    backgroundColor: 'var(--paper)',
    color: 'var(--muted)',
    borderRight: '1px solid var(--rule)',
  },
  '.cm-activeLine': { backgroundColor: 'var(--row-hover)' },
  '.cm-activeLineGutter': { backgroundColor: 'var(--row-hover)', color: 'var(--ink)' },
  '.cm-panels': { backgroundColor: 'var(--paper)', color: 'var(--ink)' },
  '.cm-tooltip': { backgroundColor: 'var(--surface)', color: 'var(--ink)', border: '1px solid var(--off)' },
  '.cm-changedLine, .cm-deletedChunk': { backgroundColor: 'var(--row-hover)' },
  '.cm-changedText': { background: 'var(--change)' },
  '.cm-deletedText, .cm-deletedChunk .cm-deletedText': { background: 'var(--change-del)' },
});

export function languageOf(l: 'yaml' | 'json'): Extension {
  return l === 'yaml' ? yaml() : json();
}

export const look: Extension = [theme, syntaxHighlighting(highlight)];
