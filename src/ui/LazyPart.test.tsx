import { fireEvent, render, screen } from '@testing-library/react';
import { type ReactNode, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { signIn, signOut, survivesReload } from '../api/session';
import { PageBoundary } from '../app/PageBoundary';
import { json, loginDoc, mockFetch, SERVER } from '../test/http';
import { CodeEditor } from './CodeEditor';
import { DiffView } from './DiffView';

/** CodeMirror's code is gone from the server, as after a console upgrade. */
const gone = vi.hoisted(() => () => {
  throw new TypeError('Failed to fetch dynamically imported module: http://10.0.0.5/assets/x.js');
});
vi.mock('./DiffViewImpl', () => ({ default: gone }));
vi.mock('./CodeEditorImpl', () => ({ default: gone }));

beforeEach(() => {
  // React reports each caught error on the console.
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

/** An editor page: a draft in its own state, and a part that Save opens. */
function Page({ part }: { part: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <PageBoundary at="/x">
      <input aria-label="Name" />
      <button type="button" onClick={() => setOpen(true)}>
        Save
      </button>
      {open && part}
    </PageBoundary>
  );
}

describe('a part of a page whose code does not load', () => {
  it.each([
    ['the comparison', <DiffView key="d" a="{}" b="{}" aLabel="Stored" bLabel="Yours" language="json" />],
    ['the editor', <CodeEditor key="c" label="J" language="json" value="{}" onChange={() => {}} />],
  ])('%s says so in its place, and the draft beside it is kept', async (what, part) => {
    render(<Page part={part} />);
    fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'typed' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(`${what[0]?.toUpperCase()}${what.slice(1)} didn't load.`);
    expect(alert).toHaveTextContent(
      'Any edits are kept here; reloading gets it again, but loses them and asks you to sign in.',
    );
    expect(alert).not.toHaveTextContent('http');
    expect(screen.queryByText("This page didn't load")).toBeNull();
    expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('typed');
  });

  it('says nothing of signing in when a reload stays signed in', async () => {
    mockFetch((url) => (url.endsWith('/login') ? json(200, loginDoc()) : new Response(null, { status: 204 })));
    await signIn(SERVER, 'alice', 'correct horse');
    expect(survivesReload()).toBe(true);
    try {
      render(<Page part={<DiffView a="{}" b="{}" aLabel="Stored" bLabel="Yours" language="json" />} />);
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent(/Any edits are kept here; reloading gets it again, but loses them\.$/);
      expect(alert).not.toHaveTextContent('sign in');
    } finally {
      signOut('user');
      localStorage.clear();
    }
  });
});
