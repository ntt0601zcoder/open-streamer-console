import { act, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { signOut } from '../../api/session';
import { renderUi, signInAs } from '../../test/render';
import { installXhr } from '../../test/xhr';
import { UploadDialog, type UploadSpec } from './Upload';

afterEach(() => {
  signOut('user');
  vi.unstubAllGlobals();
});

function spec(over: Partial<UploadSpec> = {}): UploadSpec {
  return {
    title: 'Upload to movies',
    accept: '.mp4,.ts',
    rules: 'A file is at most 32 GiB.',
    nameLabel: 'Name',
    nameHint: 'A path below this folder.',
    nameOf: (f) => f.name,
    check: () => ({}),
    target: (name) => ({ path: `/api/v1/vod/movies/files/clips/${name}`, label: `clips/${name}` }),
    tooLarge: (name) => `${name} is too large: a VOD file is at most 32 GiB.`,
    onUploaded: vi.fn(),
    onClose: vi.fn(),
    ...over,
  };
}

const status = () => screen.getByRole('status');

async function start(s: UploadSpec) {
  await signInAs('editor');
  const xhr = installXhr();
  const user = userEvent.setup();
  renderUi(<UploadDialog {...s} />);
  await user.upload(screen.getByLabelText('File'), new File(['0123456789'], 'a.mp4', { type: 'video/mp4' }));
  expect(screen.getByLabelText('Name')).toHaveValue('a.mp4');
  await user.click(screen.getByRole('button', { name: 'Upload' }));
  return { xhr, user };
}

describe('UploadDialog', () => {
  it('progress announced politely', async () => {
    const s = spec();
    const { xhr } = await start(s);
    const x = xhr.last();
    expect(x.url).toBe('http://10.0.0.5:8081/api/v1/vod/movies/files/clips/a.mp4');
    expect(x.headers['Content-Type']).toBe('application/octet-stream');
    expect(x.headers['If-None-Match']).toBe('*');
    // The file is handed to the XHR as a slice: never read into memory.
    expect(x.body).toBeInstanceOf(Blob);
    expect((x.body as Blob).size).toBe(10);
    expect(status()).toHaveTextContent('Uploading clips/a.mp4');
    expect(status()).toHaveAttribute('aria-live', 'polite');
    act(() => x.progress(5, 10));
    expect(status()).toHaveTextContent('Uploading clips/a.mp4: 50 %');
    expect(screen.getByRole('progressbar', { name: 'Uploading clips/a.mp4' })).toHaveAttribute('value', '50');
    // Between the steps, nothing more is said.
    act(() => x.progress(6, 10));
    expect(status()).toHaveTextContent('Uploading clips/a.mp4: 50 %');
    act(() => x.progress(10, 10));
    expect(status()).toHaveTextContent('Uploading clips/a.mp4: 50 %');
    await act(async () => x.respond(201, { name: 'a.mp4', path: 'clips/a.mp4' }));
    expect(s.onUploaded).toHaveBeenCalledWith(
      expect.objectContaining({ status: 201 }),
      expect.objectContaining({ label: 'clips/a.mp4' }),
    );
  });

  it('Cancel aborts', async () => {
    const s = spec();
    const { xhr, user } = await start(s);
    act(() => xhr.last().progress(3, 10));
    await user.click(screen.getByRole('button', { name: 'Cancel upload' }));
    expect(xhr.last().aborted).toBe(true);
    expect(await screen.findByText('Upload cancelled. Nothing was stored.', { selector: 'p' })).toBeInTheDocument();
    expect(status()).toHaveTextContent('Upload cancelled');
    expect(s.onUploaded).not.toHaveBeenCalled();
    // The form is back, with the file still chosen.
    expect(screen.getByRole('button', { name: 'Upload' })).toBeInTheDocument();
    expect(screen.queryByRole('progressbar')).toBeNull();
  });

  it('closing the dialog while it sends aborts too', async () => {
    const s = spec();
    const { xhr, user } = await start(s);
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(xhr.last().aborted).toBe(true);
    expect(s.onClose).toHaveBeenCalled();
  });

  it('413 too_large message', async () => {
    const { xhr } = await start(spec());
    await act(async () =>
      xhr.last().respond(413, { error: { code: 'too_large', message: 'a VOD file is at most 34359738368 bytes' } }),
    );
    expect(screen.getByRole('alert')).toHaveTextContent('a.mp4 is too large: a VOD file is at most 32 GiB.');
  });

  it('a 413 from a proxy, with no error document, gets the same message', async () => {
    const { xhr } = await start(spec());
    await act(async () => xhr.last().respond(413, '<html>413</html>', { 'Content-Type': 'text/html' }));
    expect(screen.getByRole('alert')).toHaveTextContent('a.mp4 is too large');
  });

  it('a refusal before sending stays on the field, and nothing is sent', async () => {
    await signInAs('editor');
    const xhr = installXhr();
    const user = userEvent.setup();
    renderUi(
      <UploadDialog
        {...spec({ check: (name) => (name.startsWith('.') ? { name: "A name can't start with '.'." } : {}) })}
      />,
    );
    await user.upload(screen.getByLabelText('File'), new File(['x'], 'a.mp4'));
    await user.clear(screen.getByLabelText('Name'));
    await user.type(screen.getByLabelText('Name'), '.a.mp4');
    await user.click(screen.getByRole('button', { name: 'Upload' }));
    expect(screen.getByLabelText('Name')).toHaveAccessibleDescription(/can't start with/);
    expect(xhr.count()).toBe(0);
  });

  it('asks for a file first', async () => {
    await signInAs('editor');
    const xhr = installXhr();
    const user = userEvent.setup();
    renderUi(<UploadDialog {...spec()} />);
    await user.click(screen.getByRole('button', { name: 'Upload' }));
    expect(screen.getByLabelText('File')).toHaveAccessibleDescription(/Choose a file/);
    expect(xhr.count()).toBe(0);
  });

  it('a replace says so, sends If-Match, and a 412 says it changed', async () => {
    await signInAs('editor');
    const xhr = installXhr();
    const user = userEvent.setup();
    renderUi(
      <UploadDialog
        {...spec({
          fixedName: 'a.mp4',
          target: (name) => ({ path: `/api/v1/vod/movies/files/${name}`, label: name, ifMatch: '"e1"' }),
        })}
      />,
    );
    expect(screen.getByLabelText('Name')).toHaveAttribute('readonly');
    await user.upload(screen.getByLabelText('File'), new File(['x'], 'other.mp4'));
    expect(screen.getByLabelText('Name')).toHaveValue('a.mp4');
    await user.click(screen.getByRole('button', { name: 'Replace' }));
    expect(xhr.last().headers['If-Match']).toBe('"e1"');
    expect(xhr.last().headers['If-None-Match']).toBeUndefined();
    await act(async () =>
      xhr.last().respond(412, { error: { code: 'precondition_failed', message: 'the condition does not hold' } }),
    );
    expect(screen.getByRole('alert')).toHaveTextContent(/a\.mp4 changed since this page read it/);
  });

  it('a 412 on a new name says the file exists now', async () => {
    const { xhr } = await start(spec());
    await act(async () =>
      xhr.last().respond(412, { error: { code: 'precondition_failed', message: 'the condition does not hold' } }),
    );
    expect(screen.getByRole('alert')).toHaveTextContent(/clips\/a\.mp4 exists now/);
  });

  it('another refusal shows the server message, redacted', async () => {
    const { xhr } = await start(spec());
    await act(async () =>
      xhr.last().respond(422, {
        error: { code: 'invalid_vod_file', message: 'bad bytes from http://u:p@h/x?token=abc' },
      }),
    );
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('bad bytes from');
    expect(alert).not.toHaveTextContent('abc');
    expect(alert).not.toHaveTextContent('u:p@');
  });
});
