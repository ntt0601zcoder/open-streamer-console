import { act, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CodeEditor } from './CodeEditor';
import { DiffView } from './DiffView';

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
