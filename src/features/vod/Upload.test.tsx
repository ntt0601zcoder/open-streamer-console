import { act, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { signOut } from '../../api/session';
import { renderUi, signInAs } from '../../test/render';
import { installXhr } from '../../test/xhr';
import { tooLargeText, UploadDialog, type UploadSpec } from './Upload';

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
    tooLarge: (name, size, fromServer) => tooLargeText(name, size, fromServer, 'a VOD file is at most 32 GiB'),
    onUploaded: vi.fn(),
    onMaybeStored: vi.fn(),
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
    expect(s.onMaybeStored).not.toHaveBeenCalled();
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

  it('413 too_large message: the server’s own refusal names its limit', async () => {
    const { xhr } = await start(spec());
    await act(async () =>
      xhr.last().respond(413, { error: { code: 'too_large', message: 'a VOD file is at most 34359738368 bytes' } }),
    );
    expect(screen.getByRole('alert')).toHaveTextContent('a.mp4 is too large: a VOD file is at most 32 GiB.');
  });

  it('a 413 from a proxy, with no error document, names the proxy and the file size', async () => {
    // The page refuses a file over the server's limit before sending, so a
    // 413 without the server's document is a proxy with a lower limit. (A
    // cross-origin proxy's 413 without CORS headers reads as unreachable.)
    const { xhr } = await start(spec());
    await act(async () => xhr.last().respond(413, '<html>413</html>', { 'Content-Type': 'text/html' }));
    expect(screen.getByRole('alert')).toHaveTextContent(
      "a.mp4 (10 B) was refused as too large before it reached the server: a proxy in front of it allows less than the server does (a VOD file is at most 32 GiB). Raise the proxy's body limit",
    );
    expect(screen.getByRole('alert')).not.toHaveTextContent('a.mp4 is too large:');
  });

  it('a cancel after the whole file was sent says it may be stored, and has the list read again', async () => {
    const s = spec();
    const { xhr, user } = await start(s);
    act(() => xhr.last().progress(10, 10));
    expect(screen.getByText('Sent. The server is checking and storing it.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cancel upload' }));
    expect(xhr.last().aborted).toBe(true);
    expect(await screen.findByText(/the server may have stored it/, { selector: 'p' })).toBeInTheDocument();
    expect(screen.queryByText('Upload cancelled. Nothing was stored.', { selector: 'p' })).toBeNull();
    expect(s.onMaybeStored).toHaveBeenCalledWith(expect.objectContaining({ label: 'clips/a.mp4' }));
    expect(s.onUploaded).not.toHaveBeenCalled();
  });

  it('closing after the whole file was sent has the list read again too', async () => {
    const s = spec();
    const { xhr, user } = await start(s);
    act(() => xhr.last().progress(10, 10));
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(s.onMaybeStored).toHaveBeenCalled();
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

  it('the file picker is a Tabler control with the AA edge', async () => {
    await signInAs('editor');
    renderUi(<UploadDialog {...spec()} />);
    expect(screen.getByLabelText('File')).toHaveClass('form-control', 'input');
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

  it("the chosen file's name and size show; an image gets a local preview, revoked on a new pick and on close", async () => {
    await signInAs('editor');
    let n = 0;
    const create = vi.fn(() => `blob:local-${++n}`);
    const revoke = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, writable: true, value: create });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, writable: true, value: revoke });
    const user = userEvent.setup();
    const s = spec({
      accept: '.png,.ttf,image/png,font/ttf',
      preview: (f) => f.type === 'image/png' || f.type === 'image/jpeg',
    });
    const r = renderUi(<UploadDialog {...s} />);
    expect(document.querySelector('.upload-chosen')).toBeNull();
    const png = new File([new Uint8Array(2048)], 'logo.png', { type: 'image/png' });
    await user.upload(screen.getByLabelText('File'), png);
    const chosen = document.querySelector('.upload-chosen') as HTMLElement;
    expect(chosen).toHaveTextContent('logo.png');
    expect(chosen).toHaveTextContent('2.0 KiB');
    const img = chosen.querySelector('img') as HTMLImageElement;
    expect(img).toHaveAttribute('src', 'blob:local-1');
    expect(img).toHaveAttribute('alt', '');
    expect(create).toHaveBeenCalledWith(png);
    // A font: no preview, and the image's URL is revoked.
    await user.upload(screen.getByLabelText('File'), new File(['x'], 'title.ttf', { type: 'font/ttf' }));
    expect(revoke).toHaveBeenCalledWith('blob:local-1');
    expect(document.querySelector('.upload-chosen img')).toBeNull();
    expect(document.querySelector('.upload-chosen')).toHaveTextContent('title.ttf');
    await user.upload(screen.getByLabelText('File'), png);
    expect(document.querySelector('.upload-chosen img')).toHaveAttribute('src', 'blob:local-2');
    r.unmount();
    expect(revoke).toHaveBeenCalledWith('blob:local-2');
    expect(create).toHaveBeenCalledTimes(2);
  });

  it('without preview, a chosen file shows its name and size and no image is made', async () => {
    await signInAs('editor');
    const create = vi.fn(() => 'blob:x');
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, writable: true, value: create });
    const user = userEvent.setup();
    renderUi(<UploadDialog {...spec()} />);
    await user.upload(screen.getByLabelText('File'), new File(['0123456789'], 'a.mp4', { type: 'video/mp4' }));
    expect(document.querySelector('.upload-chosen')).toHaveTextContent('a.mp4');
    expect(document.querySelector('.upload-chosen')).toHaveTextContent('10 B');
    expect(document.querySelector('.upload-chosen img')).toBeNull();
    expect(create).not.toHaveBeenCalled();
  });
});
