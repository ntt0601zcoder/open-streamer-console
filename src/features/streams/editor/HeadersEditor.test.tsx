import { screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Stream } from '../../../api/queries';
import { signOut } from '../../../api/session';
import { openEditor, saveAndConfirm } from '../../../test/editor';

vi.mock('../../../ui/CodeEditor', () => import('../../../test/editorMocks').then((m) => m.codeEditor));
vi.mock('../../../ui/DiffView', () => import('../../../test/editorMocks').then((m) => m.diffView));

afterEach(() => {
  signOut('user');
  history.replaceState(null, '', location.pathname);
});

const URL_A = 'http://cdn.example/a.m3u8';
const withHeaders = (headers?: Record<string, string>): Stream => ({
  name: 'cam1',
  inputs: [{ url: URL_A, ...(headers === undefined ? {} : { headers }) }],
});

/** Opens cam1, stored as one http input with these headers, and its Advanced options. */
async function open(headers?: Record<string, string>) {
  const raw = withHeaders(headers);
  const r = await openEditor({ raw, resolved: raw });
  await r.u.click(screen.getByText('Advanced options for input 1'));
  return r;
}

const row = (k: number) => screen.getByRole('group', { name: `Header ${k}` });
const name = (k: number) => screen.getByRole('textbox', { name: `Header name ${k}` }) as HTMLInputElement;
const value = (k: number) => screen.getByLabelText(`Value of header ${k}`) as HTMLInputElement;
const addHeader = () => screen.getByRole('button', { name: 'Add header' });

/** No text node, attribute or input value of the page holds text. */
function nowhere(text: string) {
  expect(document.body.innerHTML).not.toContain(text);
  for (const el of document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea'))
    expect(el.value).not.toContain(text);
}

describe('HeadersEditor', { timeout: 20_000 }, () => {
  it('adding two headers before naming either keeps both rows', async () => {
    const { u } = await open();
    await u.click(addHeader());
    await u.click(addHeader());
    expect(name(1)).toHaveValue('');
    expect(name(2)).toHaveValue('');
    expect(value(1)).toHaveAttribute('type', 'password');
    expect(value(2)).toHaveAttribute('type', 'password');
    expect(name(2)).toHaveFocus();
  });

  it('typing X-Api-Key in a new row beside a stored X-Api keeps X-Api as xxxxx with Replace, and the new row as typed', async () => {
    const { u } = await open({ 'X-Api': 'xxxxx' });
    await u.click(addHeader());
    await u.type(name(2), 'X-Api-Key');
    await u.type(value(2), 'typed-2');
    expect(name(1)).toHaveValue('X-Api');
    expect(value(1)).toHaveValue('xxxxx');
    expect(within(row(1)).getByRole('button', { name: 'Replace' })).toBeInTheDocument();
    expect(name(2)).toHaveValue('X-Api-Key');
    expect(value(2)).toHaveValue('typed-2');
    expect(value(2)).toHaveAttribute('type', 'password');
  });

  it("backspacing a name through a sibling's name (X-AB to X-A beside X-A) keeps both rows and both values", async () => {
    const { u } = await open({ 'X-A': 'xxxxx' });
    await u.click(addHeader());
    await u.type(name(2), 'X-AB');
    await u.type(value(2), 'second');
    await u.type(name(2), '{Backspace}');
    expect(name(1)).toHaveValue('X-A');
    expect(name(2)).toHaveValue('X-A');
    expect(value(1)).toHaveValue('xxxxx');
    expect(value(2)).toHaveValue('second');
    expect(screen.queryByRole('group', { name: 'Header 3' })).toBeNull();
  });

  it('Save with an empty name, or a name repeated with its case ignored, shows the error on that row and sends nothing; fixing it and saving round-trips', async () => {
    const { srv, u } = await open({ 'X-A': 'xxxxx' });
    await u.click(addHeader());
    await u.type(value(2), 'second');
    await u.click(screen.getByRole('button', { name: 'Save' }));
    expect(name(2)).toHaveAttribute('aria-invalid', 'true');
    expect(name(2)).toHaveAccessibleDescription(expect.stringContaining('Give the header a name, or remove the row.'));
    expect(name(1)).not.toHaveAttribute('aria-invalid');
    await u.type(name(2), 'x-a');
    expect(name(2)).not.toHaveAttribute('aria-invalid');
    await u.click(screen.getByRole('button', { name: 'Save' }));
    expect(name(2)).toHaveAccessibleDescription(expect.stringContaining('x-a is already a header of this input.'));
    expect(srv.puts).toHaveLength(0);
    await u.clear(name(2));
    await u.type(name(2), 'X-B');
    await saveAndConfirm(u);
    await waitFor(() => expect(srv.puts).toHaveLength(1));
    expect(srv.puts[0]?.body.inputs?.[0]?.headers).toEqual({ 'X-A': 'xxxxx', 'X-B': 'second' });
  });

  it('a stored value shows xxxxx with Replace; Keep sends xxxxx back; a new value is a password field; the value text is never in the DOM after Keep', async () => {
    const { srv, u } = await open({ 'X-A': 'xxxxx' });
    expect(value(1)).toHaveValue('xxxxx');
    expect(value(1)).toHaveAttribute('readonly');
    await u.click(within(row(1)).getByRole('button', { name: 'Replace' }));
    expect(value(1)).toHaveAttribute('type', 'password');
    await u.type(value(1), 'SecretTyped1');
    await u.click(within(row(1)).getByRole('button', { name: 'Keep' }));
    expect(value(1)).toHaveValue('xxxxx');
    nowhere('SecretTyped1');
    await u.click(addHeader());
    await u.type(name(2), 'X-B');
    await u.type(value(2), 'NewValue2');
    expect(value(2)).toHaveAttribute('type', 'password');
    await saveAndConfirm(u);
    await waitFor(() => expect(srv.puts).toHaveLength(1));
    expect(srv.puts[0]?.body.inputs?.[0]?.headers).toEqual({ 'X-A': 'xxxxx', 'X-B': 'NewValue2' });
  });

  it('renaming a stored header keeps xxxxx on screen; Save refuses it with "xxxxx keeps a stored value only under its stored name …"; setting the name back saves', async () => {
    const { srv, u } = await open({ 'X-A': 'xxxxx' });
    await u.type(screen.getByRole('textbox', { name: 'PIDs to keep' }), '256');
    await u.clear(name(1));
    await u.type(name(1), 'X-Z');
    expect(value(1)).toHaveValue('xxxxx');
    expect(within(row(1)).getByRole('button', { name: 'Replace' })).toBeInTheDocument();
    expect(within(row(1)).queryByRole('button', { name: 'Keep' })).toBeNull();
    await u.click(screen.getByRole('button', { name: 'Save' }));
    expect(value(1)).toHaveAttribute('aria-invalid', 'true');
    expect(value(1)).toHaveAccessibleDescription(
      expect.stringContaining(
        'xxxxx keeps a stored value only under its stored name: type the value, or set the name back.',
      ),
    );
    expect(srv.puts).toHaveLength(0);
    await u.clear(name(1));
    await u.type(name(1), 'X-A');
    await saveAndConfirm(u);
    await waitFor(() => expect(srv.puts).toHaveLength(1));
    expect(srv.puts[0]?.body.inputs?.[0]).toEqual({ url: URL_A, pids: [256], headers: { 'X-A': 'xxxxx' } });
  });

  it('Remove header 1 of 2: header 2 keeps its display', async () => {
    const { u } = await open({ 'X-A': 'xxxxx', 'X-B': 'xxxxx' });
    await u.click(screen.getByRole('button', { name: 'Remove header 1' }));
    expect(name(1)).toHaveValue('X-B');
    expect(value(1)).toHaveValue('xxxxx');
    expect(within(row(1)).getByRole('button', { name: 'Replace' })).toBeInTheDocument();
    expect(name(1)).toHaveFocus();
    await u.click(addHeader());
    await u.type(name(2), 'X-C');
    await u.type(value(2), 'typed3');
    await u.click(screen.getByRole('button', { name: 'Remove header 1' }));
    expect(name(1)).toHaveValue('X-C');
    expect(value(1)).toHaveAttribute('type', 'password');
    expect(value(1)).toHaveValue('typed3');
    expect(within(row(1)).queryByRole('button', { name: 'Replace' })).toBeNull();
    await u.click(screen.getByRole('button', { name: 'Remove header 1' }));
    expect(addHeader()).toHaveFocus();
  });

  it('the list says "Sent only to this URL\'s host and port."', async () => {
    await open({ 'X-A': 'xxxxx' });
    const list = screen.getByRole('group', { name: 'Headers of input 1' });
    expect(list).toHaveTextContent("Sent only to this URL's host and port.");
    expect(list).toHaveTextContent('Values are write-only: a stored one shows as xxxxx.');
  });

  it('Add header is never disabled; Save with 17 refuses with the count under the list', async () => {
    const sixteen = Object.fromEntries(Array.from({ length: 16 }, (_, i) => [`X-${i}`, 'xxxxx']));
    const { srv, u } = await open(sixteen);
    expect(addHeader()).toBeEnabled();
    await u.click(addHeader());
    await u.type(name(17), 'X-16');
    await u.type(value(17), 'v');
    expect(addHeader()).toBeEnabled();
    await u.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByRole('group', { name: 'Headers of input 1' })).toHaveTextContent('At most 16 headers.');
    expect(srv.puts).toHaveLength(0);
  });
});
