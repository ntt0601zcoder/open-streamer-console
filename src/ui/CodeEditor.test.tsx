import { EditorView } from '@codemirror/view';
import { act, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CodeEditor } from './CodeEditor';
import { CM_THEME_SPEC, SYNTAX_COLOURS } from './cmTheme';
import { DiffView } from './DiffView';

// CodeMirror loads lazily (waits of up to 5 s): more than the default 5 s under load.
vi.setConfig({ testTimeout: 15_000 });

describe('CodeEditor', () => {
  it('loads CodeMirror lazily, labelled, with the text', async () => {
    const onChange = vi.fn();
    render(<CodeEditor label="Config YAML" language="yaml" value={'server:\n  log: info\n'} onChange={onChange} />);
    expect(screen.getByText('Loading the editor…')).toBeInTheDocument();
    const box = await screen.findByRole('textbox', { name: 'Config YAML' }, { timeout: 5000 });
    expect(box).toHaveTextContent('log: info');
  });

  it('an outside value change replaces the text, and the view is handed out', async () => {
    let view: { state: { doc: { toString(): string } } } | undefined;
    const { rerender } = render(
      <CodeEditor label="J" language="json" value="{}" onChange={() => {}} onView={(v) => (view = v)} />,
    );
    await screen.findByRole('textbox', { name: 'J' }, { timeout: 5000 });
    rerender(<CodeEditor label="J" language="json" value='{"a":1}' onChange={() => {}} onView={(v) => (view = v)} />);
    await waitFor(() => expect(view?.state.doc.toString()).toBe('{"a":1}'));
  });
});

describe('CodeEditor marks', () => {
  it('marks puts cm-refusedLine on the lines holding those offsets, and follows the prop', async () => {
    const text = 'a: 1\nb: 2\nc: 3\n';
    const { rerender } = render(
      <CodeEditor label="M" language="yaml" value={text} onChange={() => {}} marks={[text.indexOf('b'), 7]} />,
    );
    await screen.findByRole('textbox', { name: 'M' }, { timeout: 5000 });
    // Two offsets on the same line mark it once.
    await waitFor(() => expect(document.querySelectorAll('.cm-refusedLine')).toHaveLength(1));
    expect(document.querySelector('.cm-refusedLine')).toHaveTextContent('b: 2');
    rerender(<CodeEditor label="M" language="yaml" value={text} onChange={() => {}} marks={[0, 99]} />);
    // An offset past the end is ignored; the old mark goes.
    await waitFor(() => expect(document.querySelector('.cm-refusedLine')).toHaveTextContent('a: 1'));
    expect(document.querySelectorAll('.cm-refusedLine')).toHaveLength(1);
    rerender(<CodeEditor label="M" language="yaml" value={text} onChange={() => {}} />);
    await waitFor(() => expect(document.querySelector('.cm-refusedLine')).toBeNull());
  });
});

describe('DiffView', () => {
  it('shows both sides with their labels', async () => {
    await act(async () => {
      render(<DiffView a={'a: 1\n'} b={'a: 2\n'} aLabel="Stored" bLabel="Yours" language="yaml" />);
    });
    expect(await screen.findByText('Stored', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByText('Yours')).toBeInTheDocument();
    await waitFor(() => expect(document.querySelector('.cm-mergeView')).not.toBeNull(), { timeout: 5000 });
  });
});

describe('DiffView on a phone', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('below 576 px it is one unified view: yours, with the stored lines shown removed', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({
      matches: q.includes('max-width'),
      media: q,
      addEventListener() {},
      removeEventListener() {},
    }));
    await act(async () => {
      render(<DiffView a={'a: 1\n'} b={'a: 2\n'} aLabel="Stored" bLabel="Yours" language="yaml" />);
    });
    await waitFor(() => expect(document.querySelector('.diff-unified .cm-editor')).not.toBeNull(), { timeout: 5000 });
    expect(document.querySelector('.cm-mergeView')).toBeNull();
    expect(document.querySelector('.cm-deletedChunk')).toHaveTextContent('a: 1');
    expect(document.querySelector('.cm-changedLine')).toHaveTextContent('a: 2');
    expect(document.querySelector('[aria-label="Yours, against Stored"]')).toHaveAttribute('tabindex', '0');
    // The legend: one row, a swatch in the change colour before each word.
    const legend = document.querySelector('.diff-unified .diff-labels') as HTMLElement;
    expect(legend).toHaveClass('diff-legend');
    expect(screen.getByText('Stored: removed').querySelector('.diff-swatch-del')).not.toBeNull();
    expect(screen.getByText('Yours: added').querySelector('.diff-swatch-add')).not.toBeNull();
  });

  it('opens at the first change, centred, as the two-column view does', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({
      matches: q.includes('max-width'),
      media: q,
      addEventListener() {},
      removeEventListener() {},
    }));
    const scroll = vi.spyOn(EditorView, 'scrollIntoView');
    const lines = Array.from({ length: 60 }, (_, i) => `k${i}: ${i}`);
    const a = `${lines.join('\n')}\n`;
    const b = `${lines.map((l, i) => (i === 45 ? 'k45: changed' : l)).join('\n')}\n`;
    try {
      await act(async () => {
        render(<DiffView a={a} b={b} aLabel="Stored" bLabel="Yours" language="yaml" />);
      });
      await waitFor(() => expect(document.querySelector('.diff-unified .cm-editor')).not.toBeNull(), {
        timeout: 5000,
      });
      const at = b.indexOf('k45: changed');
      expect(scroll).toHaveBeenCalledWith(at, { y: 'center' });
    } finally {
      scroll.mockRestore();
    }
  });
});

describe('keyboard reach', () => {
  it('each editing area is a tab stop, the read-only side of a diff too', async () => {
    render(<CodeEditor label="K" language="yaml" value="a: 1" onChange={() => {}} />);
    expect(await screen.findByRole('textbox', { name: 'K' }, { timeout: 5000 })).toHaveAttribute('tabindex', '0');
    await act(async () => {
      render(<DiffView a={'a: 1\n'} b={'a: 2\n'} aLabel="Left" bLabel="Right" language="yaml" />);
    });
    await waitFor(() => expect(document.querySelector('[aria-label="Left"]')).toHaveAttribute('tabindex', '0'), {
      timeout: 5000,
    });
    expect(document.querySelector('[aria-label="Right"]')).toHaveAttribute('tabindex', '0');
  });
});

/**
 * The --code-* colours (theme.css) against Tabler's surfaces, WebAIM's
 * formula (relative luminance, (L1 + 0.05) / (L2 + 0.05)). The surface is
 * --tblr-bg-surface: white in light, --tblr-gray-800 (oklch 26.86 %, Y
 * 0.0194) in dark. The active line is the primary (#066fd1) at 8 % over it,
 * the selection --selection, a change --change or --change-del.
 *
 *   token     light (surface / active / selection)   dark (surface / active / selection)
 *   key       #0d5c66  7.66 / 6.87 / 5.72          #7fd0d9  8.60 / 8.06 / 6.27
 *   string    #8f3b0a  7.51 / 6.72 / 5.60          #f2a679  7.57 / 7.10 / 5.53
 *   number    #2b6a2f  6.55 / 5.87 / 4.89          #9ed39a  8.82 / 8.27 / 6.44
 *   atom      #6a3c9c  7.67 / 6.87 / 5.72          #c6a8f5  7.44 / 6.97 / 5.43
 *   keyword   #1f55b0  7.04 / 6.30 / 5.25          #8ab4f8  7.18 / 6.73 / 5.24
 *   invalid   #b3122e  6.90 / 6.18 / 5.15          #ff97a3  7.36 / 6.90 / 5.37
 *
 * On --change and --change-del every token stays at 4.65 or more. The
 * gutter's line numbers, --tblr-secondary on --tblr-bg-surface-secondary,
 * are 4.54 in light (gray-500 on gray-50) and 7.11 in dark (gray-400 on
 * gray-900). Comments and meta use --tblr-secondary-color, the body
 * colour at 75 %. axe checks the rendered page in both themes.
 */
describe('the CodeMirror theme', () => {
  const COLOUR_KEYS = /color|background|border|outline|caret|shadow/i;

  function colourValues(spec: Record<string, Record<string, string>>): [string, string][] {
    const out: [string, string][] = [];
    for (const [sel, rules] of Object.entries(spec))
      for (const [k, v] of Object.entries(rules))
        if (COLOUR_KEYS.test(k) && !/width|radius/i.test(k)) out.push([`${sel} ${k}`, v]);
    return out;
  }

  it('the CodeMirror theme uses only CSS variables for colour', () => {
    const values = colourValues(CM_THEME_SPEC as Record<string, Record<string, string>>);
    expect(values.length).toBeGreaterThan(10);
    for (const [where, v] of values) {
      expect(v, where).toMatch(/var\(--/);
      expect(v, where).not.toMatch(/#[0-9a-f]{3,8}\b|rgb\(/i);
    }
    for (const v of Object.values(SYNTAX_COLOURS)) expect(v).toMatch(/^var\(--(code-|tblr-)[a-z-]+\)$/);
  });

  it('is on Tabler: the surface, gutters, an 8 % primary active line, the primary cursor and the mono font', () => {
    const s = CM_THEME_SPEC as Record<string, Record<string, string>>;
    expect(s['&']?.backgroundColor).toBe('var(--tblr-bg-surface)');
    expect(s['&']?.color).toBe('var(--tblr-body-color)');
    expect(s['.cm-gutters']?.backgroundColor).toBe('var(--tblr-bg-surface-secondary)');
    expect(s['.cm-gutters']?.color).toBe('var(--tblr-secondary)');
    expect(s['.cm-activeLine']?.backgroundColor).toBe('color-mix(in srgb, var(--tblr-primary) 8%, transparent)');
    expect(s['.cm-cursor, .cm-dropCursor']?.borderLeftColor).toBe('var(--tblr-primary)');
    expect(s['.cm-scroller']?.fontFamily).toBe('var(--tblr-font-monospace)');
  });
});
