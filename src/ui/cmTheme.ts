import { json } from '@codemirror/lang-json';
import { yaml } from '@codemirror/lang-yaml';
import { defaultHighlightStyle, HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import type { Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';

/**
 * CodeMirror on Tabler's variables, so the theme toggle restyles an open
 * editor without a remount (R-CN15), with AA contrast (R-CN16; the values
 * are worked out in CodeEditor.test). Loaded only with the lazy editor.
 */

// The default style's colours, mapped to the code tokens of theme.css.
// Reusing its tag list keeps @lezer/highlight out of our imports (R5-5).
export const SYNTAX_COLOURS: Record<string, string> = {
  '#708': 'var(--code-keyword)',
  '#219': 'var(--code-atom)',
  '#164': 'var(--code-number)',
  '#a11': 'var(--code-string)',
  '#e40': 'var(--code-string)',
  '#00f': 'var(--tblr-body-color)',
  '#30a': 'var(--tblr-body-color)',
  '#085': 'var(--code-atom)',
  '#167': 'var(--code-atom)',
  '#256': 'var(--code-atom)',
  '#00c': 'var(--code-key)',
  '#940': 'var(--tblr-secondary-color)',
  '#f00': 'var(--code-invalid)',
  '#404740': 'var(--tblr-secondary-color)',
};

export const highlight = HighlightStyle.define(
  defaultHighlightStyle.specs.map((s) =>
    typeof s.color === 'string' ? { ...s, color: SYNTAX_COLOURS[s.color] ?? 'var(--tblr-body-color)' } : s,
  ),
);

/** What EditorView.theme gets: every colour a var(--…), none written out. */
export const CM_THEME_SPEC = {
  '&': {
    color: 'var(--tblr-body-color)',
    backgroundColor: 'var(--tblr-bg-surface)',
    fontSize: '0.8125rem',
    border: 'var(--tblr-border-width) solid var(--tblr-border-color)',
    borderRadius: 'var(--tblr-border-radius)',
  },
  '&.cm-focused': {
    outline: 'var(--focus-width) solid var(--tblr-primary)',
    outlineOffset: 'var(--focus-offset)',
  },
  '.cm-scroller': { fontFamily: 'var(--tblr-font-monospace)', lineHeight: '1.6' },
  '.cm-content': { caretColor: 'var(--tblr-primary)' },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--tblr-primary)', borderLeftWidth: '2px' },
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, ::selection': {
    backgroundColor: 'var(--selection)',
  },
  '.cm-gutters': {
    backgroundColor: 'var(--tblr-bg-surface-secondary)',
    color: 'var(--tblr-secondary)',
    borderRight: 'var(--tblr-border-width) solid var(--tblr-border-color)',
  },
  '.cm-activeLine': { backgroundColor: 'color-mix(in srgb, var(--tblr-primary) 8%, transparent)' },
  // The active line's number in the body colour: the tint under it would take the grey below 4.5:1.
  '.cm-activeLineGutter': {
    backgroundColor: 'color-mix(in srgb, var(--tblr-primary) 8%, transparent)',
    color: 'var(--tblr-body-color)',
  },
  '.cm-foldPlaceholder': {
    backgroundColor: 'var(--tblr-bg-surface-secondary)',
    color: 'var(--tblr-secondary-color)',
    border: 'var(--tblr-border-width) solid var(--tblr-border-color)',
  },
  '.cm-panels': { backgroundColor: 'var(--tblr-bg-surface-secondary)', color: 'var(--tblr-body-color)' },
  '.cm-panels.cm-panels-top': { borderBottom: 'var(--tblr-border-width) solid var(--tblr-border-color)' },
  '.cm-panels.cm-panels-bottom': { borderTop: 'var(--tblr-border-width) solid var(--tblr-border-color)' },
  '.cm-tooltip': {
    backgroundColor: 'var(--tblr-bg-surface)',
    color: 'var(--tblr-body-color)',
    border: 'var(--tblr-border-width) solid var(--tblr-border-color)',
  },
  '.cm-searchMatch': { backgroundColor: 'var(--change)' },
  '.cm-searchMatch.cm-searchMatch-selected': { backgroundColor: 'var(--selection)' },
  '.cm-selectionMatch': { backgroundColor: 'var(--selection)' },
  '&.cm-focused .cm-matchingBracket': { backgroundColor: 'var(--selection)', color: 'var(--tblr-body-color)' },
  '.cm-changedLine, .cm-deletedChunk': { backgroundColor: 'var(--row-hover)' },
  '.cm-changedText': { background: 'var(--change)' },
  '.cm-deletedText, .cm-deletedChunk .cm-deletedText': { background: 'var(--change-del)' },
  // A line the server refused (the config's 422): a tint and a bar in the tally colour.
  '.cm-refusedLine': {
    backgroundColor: 'color-mix(in srgb, var(--os-tally) 10%, transparent)',
    boxShadow: 'inset 3px 0 0 var(--os-tally)',
  },
} as const;

export const theme = EditorView.theme(CM_THEME_SPEC);

export function languageOf(l: 'yaml' | 'json'): Extension {
  return l === 'yaml' ? yaml() : json();
}

export const look: Extension = [theme, syntaxHighlighting(highlight)];
