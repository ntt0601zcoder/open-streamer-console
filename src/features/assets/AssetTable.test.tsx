import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { signOut } from '../../api/session';
import { Assets } from '../../pages/Assets';
import { headerOf, json, mockFetch } from '../../test/http';
import { renderUi, signInAs } from '../../test/render';
import { installXhr } from '../../test/xhr';
import { type Asset, assetKind, uploadSummary } from './AssetTable';

afterEach(() => {
  signOut('user');
  vi.unstubAllGlobals();
});

const LOGO: Asset = {
  name: 'logo.png',
  kind: 'image',
  type: 'image/png',
  size: 2048,
  modified: '2026-12-07T09:05:03Z',
  etag: '"e-logo"',
  used_by: ['cam1', 'cam2'],
};
const FONT: Asset = {
  name: 'title.ttf',
  kind: 'font',
  type: 'font/ttf',
  size: 3 << 20,
  modified: '2026-12-06T10:00:00Z',
  etag: '"e-font"',
  used_by: [],
};

function serve(assets: Asset[] = [LOGO, FONT], onDelete?: (init: RequestInit) => Response) {
  return mockFetch((url, init) => {
    if (url.endsWith('/api/v1/assets') && (init.method ?? 'GET') === 'GET') return json(200, { assets });
    if (init.method === 'DELETE' && onDelete !== undefined) return onDelete(init);
    return json(404, { error: { code: 'not_found', message: 'not found' } });
  });
}

const PUT_OK = (name: string, extra: object = {}) => ({
  ...LOGO,
  name,
  refreshed: [],
  retried: [],
  ...extra,
});

describe('AssetTable', () => {
  it('the columns', async () => {
    await signInAs('editor');
    serve();
    renderUi(<Assets />);
    const table = await screen.findByRole('table', { name: 'Assets' });
    const headers = within(table)
      .getAllByRole('columnheader')
      .map((h) => h.textContent);
    expect(headers).toEqual(['Preview', 'Name', 'Kind', 'Type', 'Size', 'Modified', 'Used by', 'Actions']);
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(2);
    const logo = within(rows[0] as HTMLElement);
    expect(logo.getByText('logo.png')).toBeInTheDocument();
    expect(logo.getByText('Image')).toBeInTheDocument();
    expect(logo.getByText('image/png')).toBeInTheDocument();
    expect(logo.getByText('2.0 KiB')).toBeInTheDocument();
    expect(logo.getByRole('link', { name: 'cam1' })).toHaveAttribute('href', '/streams/cam1');
    expect(logo.getByRole('link', { name: 'cam2' })).toBeInTheDocument();
    const font = within(rows[1] as HTMLElement);
    expect(font.getByText('Font')).toBeInTheDocument();
    expect(font.getByText('3.0 MiB')).toBeInTheDocument();
    expect(font.getByText('None')).toBeInTheDocument();
    expect(screen.getByText('2 assets')).toBeInTheDocument();
  });

  it('a new upload sends If-None-Match * and application/octet-stream; a replace sends If-Match', async () => {
    await signInAs('editor');
    serve();
    const xhr = installXhr();
    const user = userEvent.setup();
    renderUi(<Assets />);
    await screen.findByRole('table', { name: 'Assets' });

    await user.click(screen.getByRole('button', { name: 'Upload an asset' }));
    const dialog = screen.getByRole('dialog', { name: 'Upload an asset' });
    await user.upload(within(dialog).getByLabelText('File'), new File(['png'], 'My Logo.PNG', { type: 'image/png' }));
    // The name is suggested in lower case, spaces as '-'.
    expect(within(dialog).getByLabelText('Name')).toHaveValue('my-logo.png');
    await user.click(within(dialog).getByRole('button', { name: 'Upload' }));
    let x = xhr.last();
    expect(x.method).toBe('PUT');
    expect(x.url).toBe('http://10.0.0.5:8081/api/v1/assets/my-logo.png');
    expect(x.headers['Content-Type']).toBe('application/octet-stream');
    expect(x.headers['If-None-Match']).toBe('*');
    expect(x.headers['If-Match']).toBeUndefined();
    await act(async () =>
      x.respond(201, PUT_OK('my-logo.png', { refreshed: [{ stream: 'cam1', ok: true }] }), { ETag: '"n"' }),
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent('Uploaded my-logo.png. cam1 took the new file.');

    // Replace from the row: the name is fixed, and the row's ETag goes as If-Match.
    await user.click(screen.getByRole('button', { name: 'Replace logo.png' }));
    const again = screen.getByRole('dialog', { name: 'Replace logo.png' });
    expect(within(again).getByLabelText('Name')).toHaveValue('logo.png');
    await user.upload(within(again).getByLabelText('File'), new File(['png'], 'new.png', { type: 'image/png' }));
    await user.click(within(again).getByRole('button', { name: 'Replace' }));
    x = xhr.last();
    expect(x.url).toBe('http://10.0.0.5:8081/api/v1/assets/logo.png');
    expect(x.headers['If-Match']).toBe('"e-logo"');
    expect(x.headers['If-None-Match']).toBeUndefined();
    expect(x.headers['Content-Type']).toBe('application/octet-stream');
  });

  it('typing the name of an existing asset turns the upload into a replace', async () => {
    await signInAs('editor');
    serve();
    const xhr = installXhr();
    const user = userEvent.setup();
    renderUi(<Assets />);
    await screen.findByRole('table', { name: 'Assets' });
    await user.click(screen.getByRole('button', { name: 'Upload an asset' }));
    const dialog = screen.getByRole('dialog');
    await user.upload(within(dialog).getByLabelText('File'), new File(['png'], 'logo.png'));
    expect(within(dialog).getByText('logo.png exists. Uploading replaces it.')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Replace' }));
    expect(xhr.last().headers['If-Match']).toBe('"e-logo"');
  });

  it('a name or a size the server would refuse is refused before sending', async () => {
    await signInAs('editor');
    serve();
    const xhr = installXhr();
    const user = userEvent.setup();
    renderUi(<Assets />);
    await screen.findByRole('table', { name: 'Assets' });
    await user.click(screen.getByRole('button', { name: 'Upload an asset' }));
    const dialog = screen.getByRole('dialog');
    const big = new File(['x'], 'big.png');
    Object.defineProperty(big, 'size', { value: (1 << 20) + 1 });
    await user.upload(within(dialog).getByLabelText('File'), big);
    await user.click(within(dialog).getByRole('button', { name: 'Upload' }));
    expect(within(dialog).getByLabelText('File')).toHaveAccessibleDescription(
      /This file is 1\.0 MiB, and an image is at most 1 MiB\. Nothing was sent\./,
    );
    await user.clear(within(dialog).getByLabelText('Name'));
    await user.type(within(dialog).getByLabelText('Name'), 'logo.gif');
    await user.click(within(dialog).getByRole('button', { name: 'Upload' }));
    expect(within(dialog).getByLabelText('Name')).toHaveAccessibleDescription(/No asset can have this name/);
    expect(xhr.count()).toBe(0);
  });

  it('409 asset_in_use lists streams and templates', async () => {
    await signInAs('editor');
    const { calls } = serve([LOGO], () =>
      json(409, {
        error: {
          code: 'asset_in_use',
          message: 'the asset is in use by 2 streams and 1 template; take it out of them first',
          errors: ['cam1', 'cam2', 'template news'],
        },
      }),
    );
    const user = userEvent.setup();
    renderUi(<Assets />);
    await screen.findByRole('table', { name: 'Assets' });
    await user.click(screen.getByRole('button', { name: 'Delete logo.png' }));
    const dialog = screen.getByRole('dialog', { name: 'Delete logo.png?' });
    await user.click(within(dialog).getByRole('button', { name: 'Delete' }));
    const alert = await within(dialog).findByRole('alert');
    expect(alert).toHaveTextContent(
      'logo.png is in use, so it was not deleted. Take it out of their watermarks first.',
    );
    const groups = within(alert).getAllByRole('definition');
    expect(groups[0]).toHaveTextContent('cam1, cam2');
    expect(within(groups[0] as HTMLElement).getByRole('link', { name: 'cam1' })).toHaveAttribute(
      'href',
      '/streams/cam1',
    );
    expect(within(alert).getByText('Templates')).toBeInTheDocument();
    expect(groups[1]).toHaveTextContent('news');
    const del = calls.find((c) => c.init.method === 'DELETE');
    expect(del?.url).toBe('http://10.0.0.5:8081/api/v1/assets/logo.png');
    expect(headerOf(del?.init ?? {}, 'If-Match')).toBe('"e-logo"');
    // The dialog stays, so the editor reads the list.
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('a capped in-use list keeps the server’s "and N more"', async () => {
    await signInAs('editor');
    serve([LOGO], () =>
      json(409, { error: { code: 'asset_in_use', message: 'in use', errors: ['cam1', 'and 20 more'] } }),
    );
    const user = userEvent.setup();
    renderUi(<Assets />);
    await screen.findByRole('table', { name: 'Assets' });
    await user.click(screen.getByRole('button', { name: 'Delete logo.png' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }));
    const alert = await screen.findByRole('alert');
    // The cap may have cut streams or templates: the rest stands on its own line, in no group.
    expect(within(alert).getByRole('definition')).toHaveTextContent(/^cam1$/);
    expect(within(alert).getByText('And 20 more.')).toBeInTheDocument();
  });

  it('a delete that succeeds closes and says so', async () => {
    await signInAs('editor');
    serve([LOGO], () => new Response(null, { status: 204 }));
    const user = userEvent.setup();
    renderUi(<Assets />);
    await screen.findByRole('table', { name: 'Assets' });
    await user.click(screen.getByRole('button', { name: 'Delete logo.png' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }));
    expect(await screen.findByText('Deleted logo.png')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('a delete of a changed asset says so', async () => {
    await signInAs('editor');
    serve([LOGO], () => json(412, { error: { code: 'precondition_failed', message: 'x' } }));
    const user = userEvent.setup();
    renderUi(<Assets />);
    await screen.findByRole('table', { name: 'Assets' });
    await user.click(screen.getByRole('button', { name: 'Delete logo.png' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('logo.png changed since this page read it');
  });

  it('422 invalid_asset shown', async () => {
    await signInAs('editor');
    serve();
    const xhr = installXhr();
    const user = userEvent.setup();
    renderUi(<Assets />);
    await screen.findByRole('table', { name: 'Assets' });
    await user.click(screen.getByRole('button', { name: 'Upload an asset' }));
    const dialog = screen.getByRole('dialog');
    await user.upload(within(dialog).getByLabelText('File'), new File(['jpeg'], 'photo.png'));
    await user.click(within(dialog).getByRole('button', { name: 'Upload' }));
    await act(async () =>
      xhr.last().respond(422, { error: { code: 'invalid_asset', message: 'the image is not a PNG' } }),
    );
    expect(within(dialog).getByRole('alert')).toHaveTextContent('the image is not a PNG');
    // The form stays, to choose another file.
    expect(within(dialog).getByRole('button', { name: 'Upload' })).toBeInTheDocument();
  });

  it('413 too_large from the server names the limit of the kind', async () => {
    await signInAs('editor');
    serve();
    const xhr = installXhr();
    const user = userEvent.setup();
    renderUi(<Assets />);
    await screen.findByRole('table', { name: 'Assets' });
    await user.click(screen.getByRole('button', { name: 'Upload an asset' }));
    const dialog = screen.getByRole('dialog');
    await user.upload(within(dialog).getByLabelText('File'), new File(['x'], 'a.ttf'));
    await user.click(within(dialog).getByRole('button', { name: 'Upload' }));
    await act(async () =>
      xhr.last().respond(413, { error: { code: 'too_large', message: 'the body is larger than 25165824 bytes' } }),
    );
    expect(within(dialog).getByRole('alert')).toHaveTextContent('a.ttf is too large: a font is at most 24 MiB.');
  });

  it('413 from a proxy in front names the proxy and the size, not the server’s limit as the cause', async () => {
    await signInAs('editor');
    serve();
    const xhr = installXhr();
    const user = userEvent.setup();
    renderUi(<Assets />);
    await screen.findByRole('table', { name: 'Assets' });
    await user.click(screen.getByRole('button', { name: 'Upload an asset' }));
    const dialog = screen.getByRole('dialog');
    await user.upload(within(dialog).getByLabelText('File'), new File([new Uint8Array(2048)], 'logo2.png'));
    await user.click(within(dialog).getByRole('button', { name: 'Upload' }));
    // nginx's own page: no error document, so ApiError code http_413.
    await act(async () => xhr.last().respond(413, '<html>413 Request Entity Too Large</html>'));
    expect(within(dialog).getByRole('alert')).toHaveTextContent(
      'logo2.png (2.0 KiB) was refused as too large before it reached the server: a proxy in front of it allows less than the server does (an image is at most 1 MiB).',
    );
  });

  it('no Upload or Delete for viewers', async () => {
    await signInAs('viewer');
    serve();
    renderUi(<Assets />);
    const table = await screen.findByRole('table', { name: 'Assets' });
    expect(screen.queryByRole('button', { name: /Upload/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Delete/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Replace/ })).toBeNull();
    expect(within(table).queryByRole('columnheader', { name: 'Actions' })).toBeNull();
    expect(within(table).getByText('logo.png')).toBeInTheDocument();
  });

  it('assets_off explains the setting; another failure is an error with Retry', async () => {
    await signInAs('viewer');
    mockFetch(() => json(409, { error: { code: 'assets_off', message: 'server.assets_dir is not set' } }));
    renderUi(<Assets />);
    expect(await screen.findByRole('heading', { name: 'Assets are off on this server' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
    // A viewer can't edit the config: no link to it.
    expect(screen.queryByRole('link', { name: 'Open the config' })).toBeNull();
  });

  it('a failed read shows the error with Retry', async () => {
    await signInAs('editor');
    mockFetch(() => json(503, { error: { code: 'unavailable', message: 'the server is stopping' } }));
    renderUi(<Assets />);
    expect(await screen.findByRole('alert')).toHaveTextContent('the server is stopping');
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });

  it('an empty list invites an upload', async () => {
    await signInAs('editor');
    serve([]);
    renderUi(<Assets />);
    expect(await screen.findByText(/No assets yet\. Upload a watermark image or a font/)).toBeInTheDocument();
    expect(screen.getByText('0 assets')).toBeInTheDocument();
  });
});

/** An IntersectionObserver whose entries the test calls in. */
function observers() {
  const all: { cb: IntersectionObserverCallback; els: Element[] }[] = [];
  class IO {
    cb: IntersectionObserverCallback;
    els: Element[] = [];
    constructor(cb: IntersectionObserverCallback) {
      this.cb = cb;
      all.push(this);
    }
    observe(el: Element) {
      this.els.push(el);
    }
    unobserve() {}
    disconnect() {
      this.els = [];
    }
    takeRecords() {
      return [];
    }
  }
  vi.stubGlobal('IntersectionObserver', IO);
  return {
    /** Puts every observed element on screen. */
    show() {
      for (const o of all)
        o.cb(
          o.els.map((target) => ({ target, isIntersecting: true }) as IntersectionObserverEntry),
          o as unknown as IntersectionObserver,
        );
    },
  };
}

describe('Assets on Tabler', () => {
  it('a Library page header; the table in a flush card with Upload in its header', async () => {
    await signInAs('editor');
    serve();
    renderUi(<Assets />);
    const h1 = screen.getByRole('heading', { level: 1, name: 'Assets' });
    expect(h1.closest('.page-header')?.querySelector('.page-pretitle')).toHaveTextContent('Library');
    const table = await screen.findByRole('table', { name: 'Assets' });
    const card = table.closest('.card') as HTMLElement;
    expect(table.closest('.card-body')).toBeNull();
    const header = card.querySelector(':scope > .card-header') as HTMLElement;
    expect(within(header).getByRole('button', { name: 'Upload an asset' })).toBeInTheDocument();
    expect(within(header).getByText('2 assets')).toBeInTheDocument();
  });

  it('an image shows a 48 px preview, read only once on screen and revoked on unmount; a font none', async () => {
    await signInAs('viewer');
    const io = observers();
    let n = 0;
    const create = vi.fn(() => `blob:asset-${++n}`);
    const revoke = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, writable: true, value: create });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, writable: true, value: revoke });
    const { calls } = mockFetch((url) => {
      if (url.endsWith('/api/v1/assets')) return json(200, { assets: [LOGO, FONT] });
      if (url.endsWith('/api/v1/assets/logo.png'))
        return new Response(new Blob(['png'], { type: 'image/png' }), { headers: { 'Content-Type': 'image/png' } });
      return json(404, { error: { code: 'not_found', message: 'no' } });
    });
    const r = renderUi(<Assets />);
    const table = await screen.findByRole('table', { name: 'Assets' });
    const [logo, font] = within(table).getAllByRole('row').slice(1) as HTMLElement[];
    const preview = (logo as HTMLElement).querySelector('.asset-preview') as HTMLElement;
    expect(preview.style.getPropertyValue('--asset-preview-size')).toBe('48px');
    // Off screen: nothing read.
    const reads = () => calls.filter((c) => c.url.endsWith('/api/v1/assets/logo.png')).length;
    expect(reads()).toBe(0);
    act(() => io.show());
    await waitFor(() => expect(preview.querySelector('img')).toHaveAttribute('src', 'blob:asset-1'));
    expect(reads()).toBe(1);
    // A font is drawn as an icon, never read.
    expect((font as HTMLElement).querySelector('.asset-preview img')).toBeNull();
    expect(calls.some((c) => c.url.endsWith('/api/v1/assets/title.ttf'))).toBe(false);
    r.unmount();
    expect(revoke).toHaveBeenCalledWith('blob:asset-1');
  });

  it("each name has a Copy button: a watermark's image or font field takes the name", async () => {
    await signInAs('viewer');
    serve();
    renderUi(<Assets />);
    const table = await screen.findByRole('table', { name: 'Assets' });
    expect(within(table).getByRole('button', { name: 'Copy logo.png' })).toBeInTheDocument();
    expect(within(table).getByRole('button', { name: 'Copy title.ttf' })).toBeInTheDocument();
  });

  it('the upload dialog previews a chosen image', async () => {
    await signInAs('editor');
    serve();
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, writable: true, value: () => 'blob:local' });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, writable: true, value: () => {} });
    const user = userEvent.setup();
    renderUi(<Assets />);
    await user.click(await screen.findByRole('button', { name: 'Upload an asset' }));
    const dialog = screen.getByRole('dialog', { name: 'Upload an asset' });
    await user.upload(within(dialog).getByLabelText('File'), new File(['p'], 'Logo.png', { type: 'image/png' }));
    expect(dialog.querySelector('.upload-chosen img')).toHaveAttribute('src', 'blob:local');
  });

  it('while the first read runs, five placeholder rows stand in, busy', async () => {
    await signInAs('viewer');
    mockFetch(() => new Promise<Response>(() => {}));
    renderUi(<Assets />);
    expect(await screen.findByText('Reading the assets…')).toHaveClass('visually-hidden');
    expect(document.querySelectorAll('tr.table-ghost')).toHaveLength(5);
    expect(document.querySelector('[aria-busy="true"]')).not.toBeNull();
  });
});

describe('asset helpers', () => {
  it('assetKind follows the server’s name rules', () => {
    expect(assetKind('logo.png')).toBe('image');
    expect(assetKind('a_b-c.jpeg')).toBe('image');
    expect(assetKind('t.otf')).toBe('font');
    expect(assetKind('Logo.png')).toBeNull();
    expect(assetKind('-a.png')).toBeNull();
    expect(assetKind('a.gif')).toBeNull();
    expect(assetKind(`${'a'.repeat(65)}.png`)).toBeNull();
  });

  it('uploadSummary says what each stream did', () => {
    const s = uploadSummary(
      {
        ...LOGO,
        refreshed: [
          { stream: 'cam1', ok: true },
          { stream: 'cam2', ok: true },
          { stream: 'cam3', ok: false, error: 'between generations' },
        ],
        retried: [{ name: 'cam4', applied: 'started' }],
      },
      true,
    );
    expect(s.tone).toBe('warn');
    expect(s.text).toBe(
      "Replaced logo.png. cam1 and cam2 took the new file. cam3 didn't take it: between generations. Tried again: cam4 (started).",
    );
    expect(uploadSummary({ ...LOGO, refreshed: [], retried: [] }, false)).toEqual({
      text: 'Uploaded logo.png.',
      tone: 'ok',
    });
  });
});
