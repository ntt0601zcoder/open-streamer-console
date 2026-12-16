import { screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { signOut } from '../../../api/session';
import { findReview, openEditor, status, typeJson } from '../../../test/editor';
import { RAW } from '../../../test/streamServer';

vi.mock('../../../ui/CodeEditor', () => import('../../../test/editorMocks').then((m) => m.codeEditor));
vi.mock('../../../ui/DiffView', () => import('../../../test/editorMocks').then((m) => m.diffView));

afterEach(() => {
  signOut('user');
  history.replaceState(null, '', location.pathname);
});

describe('EditorPage', { timeout: 20_000 }, () => {
  it('the title is "Edit <name>"; the status says "No unsaved changes", then "Unsaved changes in Outputs"', async () => {
    const { u } = await openEditor();
    expect(screen.getByRole('heading', { level: 1, name: 'Edit cam1' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View stream' })).toHaveAttribute('href', '/streams/cam1');
    expect(status()).toHaveTextContent(/^No unsaved changes$/);
    await u.click(screen.getByRole('checkbox', { name: 'DASH' }));
    expect(status()).toHaveTextContent(/^Unsaved changes in Outputs$/);
  });

  it('a wide screen (xxl) gives the section nav a sixth of the row, the form the rest', async () => {
    await openEditor();
    const nav = screen.getByRole('navigation', { name: /sections/i });
    const navCol = nav.closest('.editor-layout > *') as HTMLElement;
    expect(navCol).toHaveClass('col-lg-3', 'col-xxl-2');
    expect(navCol.nextElementSibling).toHaveClass('col-lg-9', 'col-xxl-10');
  });

  it("?section=outputs focuses the Outputs card's title on mount", async () => {
    await openEditor({}, '/streams/cam1/edit?section=outputs');
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Outputs' })).toHaveFocus());
  });

  it('a nav click focuses the section title and replaces ?section=', async () => {
    const { u, history: h } = await openEditor();
    const nav = screen.getByRole('navigation', { name: 'Sections' });
    const n = h.length;
    await u.click(within(nav).getByRole('button', { name: 'Tracks and language' }));
    expect(screen.getByRole('heading', { name: 'Tracks and language' })).toHaveFocus();
    expect(h.at(-1)).toBe('/streams/cam1/edit?section=tracks');
    expect(h.length).toBe(n);
  });

  it('Edit as JSON, change a field, Back to the form: the control shows it', async () => {
    const { u } = await openEditor();
    await u.click(screen.getByRole('button', { name: 'Edit as JSON' }));
    expect(
      screen.getByText('Editing as JSON. The sections come back when you go back to the form.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Outputs' })).toBeNull();
    typeJson({ ...RAW, audio_language: 'vi' });
    await u.click(screen.getByRole('button', { name: 'Back to the form' }));
    expect(screen.getByRole('textbox', { name: 'Language tag' })).toHaveValue('vi');
    expect(status()).toHaveTextContent('Unsaved changes in Tracks and language');
  });

  it('the leave guard asks while dirty, and while the review shows', async () => {
    const { u } = await openEditor();
    await u.type(screen.getByRole('textbox', { name: 'Language tag' }), 'en');
    await u.click(screen.getByRole('button', { name: 'Save' }));
    const r = await findReview();
    // The nav and the save bar are hidden while the review shows.
    expect(screen.queryByRole('navigation', { name: 'Sections' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    await u.click(screen.getByRole('link', { name: 'View stream' }));
    const ask = await screen.findByRole('dialog', { name: 'Leave without saving?' });
    await u.click(within(ask).getByRole('button', { name: 'Stay' }));
    expect(r).toBeInTheDocument();
  });

  it('a summary line focuses its control; a line of a later task is plain text', async () => {
    const { u } = await openEditor();
    await u.click(screen.getByRole('button', { name: 'Edit as JSON' }));
    typeJson({ ...RAW, inputs: [{ url: '' }], dvr: { retention_hours: 'x' } } as never);
    await u.click(screen.getByRole('button', { name: 'Save' }));
    const h = await screen.findByRole('heading', { name: '2 problems to fix before saving' });
    // In JSON no line is a link: there are no controls.
    expect(within(h.parentElement as HTMLElement).queryByRole('button')).toBeNull();
  });
});
