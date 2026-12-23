import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Router } from 'wouter';
import { useHashLocation } from 'wouter/use-hash-location';
import { signOut } from '../../api/session';
import { Vod } from '../../pages/Vod';
import { headerOf, json, mockFetch } from '../../test/http';
import { renderUi, signInAs } from '../../test/render';
import { installXhr } from '../../test/xhr';
import { ToastProvider } from '../../ui/Toasts';
import { inputHref, joinPath, vodFilePath, vodHref, vodPathProblem } from './Browser';

afterEach(() => {
  signOut('user');
  vi.unstubAllGlobals();
});

const MOUNTS = {
  mounts: [
    { name: 'clips', available: false, used_by: [] },
    { name: 'movies', available: true, used_by: ['cam1', 'loop'] },
  ],
};

const T = '2026-12-07T09:05:03Z';
const ROOT = {
  mount: 'movies',
  dir: '',
  truncated: false,
  entries: [
    { name: 'Phim Hay', path: 'Phim Hay', dir: true, size: 0, modified: T, etag: '', input: '', used_by: [] },
    {
      name: 'a.mp4',
      path: 'a.mp4',
      dir: false,
      size: 5 << 20,
      modified: T,
      etag: '"ea"',
      input: 'movies://a.mp4',
      used_by: ['cam1'],
    },
  ],
};
const SUB = {
  mount: 'movies',
  dir: 'Phim Hay/tập 1',
  truncated: true,
  entries: [
    {
      name: 'b.ts',
      path: 'Phim Hay/tập 1/b.ts',
      dir: false,
      size: 1024,
      modified: T,
      etag: '"eb"',
      input: 'movies://Phim Hay/tập 1/b.ts',
      used_by: [],
    },
  ],
};

function serve(over: (url: string, init: RequestInit) => Response | undefined = () => undefined) {
  return mockFetch((url, init) => {
    const o = over(url, init);
    if (o !== undefined) return o;
    const u = new URL(url);
    if (u.pathname === '/api/v1/vod') return json(200, MOUNTS);
    if (u.pathname === '/api/v1/vod/movies/files') {
      const dir = u.searchParams.get('dir') ?? '';
      if (dir === '') return json(200, ROOT);
      if (dir === 'Phim Hay/tập 1') return json(200, SUB);
    }
    return json(404, { error: { code: 'not_found', message: 'no such VOD directory' } });
  });
}

describe('VodBrowser', () => {
  it('mounts with available and used_by', async () => {
    await signInAs('viewer');
    serve();
    renderUi(<Vod />);
    const table = await screen.findByRole('table', { name: 'VOD mounts' });
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((h) => h.textContent),
    ).toEqual(['Mount', 'State', 'Used by']);
    const [clips, movies] = within(table).getAllByRole('row').slice(1) as HTMLElement[];
    expect(within(clips as HTMLElement).getByText("Can't open its folder")).toBeInTheDocument();
    expect(within(clips as HTMLElement).getByText('None')).toBeInTheDocument();
    expect(within(movies as HTMLElement).getByRole('link', { name: 'movies' })).toHaveAttribute('href', '/vod/movies');
    expect(within(movies as HTMLElement).getByText('Available')).toBeInTheDocument();
    expect(within(movies as HTMLElement).getByRole('link', { name: 'cam1' })).toHaveAttribute('href', '/streams/cam1');
    expect(within(movies as HTMLElement).getByRole('link', { name: 'loop' })).toBeInTheDocument();
  });

  it('a server with no VOD library says how to add one', async () => {
    await signInAs('editor');
    mockFetch(() => json(404, { error: { code: 'not_found', message: 'no VOD library' } }));
    renderUi(<Vod />);
    expect(await screen.findByRole('heading', { name: 'No VOD library on this server' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open the config' })).toHaveAttribute('href', '/config');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('listing, breadcrumbs, truncated note', async () => {
    await signInAs('viewer');
    const { calls } = serve();
    const user = userEvent.setup();
    const { history } = renderUi(<Vod mount="movies" />);
    const table = await screen.findByRole('table', { name: 'Folder movies://' });
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((h) => h.textContent),
    ).toEqual(['Name', 'Size', 'Modified', 'Used by', 'Input']);
    const [dirRow, fileRow] = within(table).getAllByRole('row').slice(1) as HTMLElement[];
    // A folder links to its own page, its path encoded per segment.
    expect(within(dirRow as HTMLElement).getByRole('link', { name: 'Phim Hay/' })).toHaveAttribute(
      'href',
      '/vod/movies/Phim%20Hay',
    );
    expect(within(fileRow as HTMLElement).getByText('a.mp4')).toBeInTheDocument();
    expect(within(fileRow as HTMLElement).getByText('5.0 MiB')).toBeInTheDocument();
    expect(within(fileRow as HTMLElement).getByText('movies://a.mp4')).toBeInTheDocument();
    expect(within(fileRow as HTMLElement).getByRole('button', { name: 'Copy movies://a.mp4' })).toBeInTheDocument();
    expect(screen.getByText('1 folder and 1 file')).toBeInTheDocument();
    expect(screen.queryByText(/only the first/)).toBeNull();
    const crumbs = screen.getByRole('navigation', { name: 'Folder' });
    expect(within(crumbs).getByRole('link', { name: 'All mounts' })).toHaveAttribute('href', '/vod');
    expect(within(crumbs).getByText('movies://')).toHaveAttribute('aria-current', 'page');
    await user.click(within(dirRow as HTMLElement).getByRole('link', { name: 'Phim Hay/' }));
    expect(history.at(-1)).toBe('/vod/movies/Phim%20Hay');
    expect(calls[0]?.url).toBe('http://10.0.0.5:8081/api/v1/vod/movies/files');
  });

  it('a deep folder: its path decoded from the route, crumbs to each level, and the truncated note', async () => {
    await signInAs('viewer');
    const { calls } = serve();
    renderUi(<Vod mount="movies" path="Phim%20Hay/t%E1%BA%ADp%201/" />);
    const table = await screen.findByRole('table', { name: 'Folder movies://Phim Hay/tập 1/' });
    expect(calls[0]?.url).toBe('http://10.0.0.5:8081/api/v1/vod/movies/files?dir=Phim+Hay%2Ft%E1%BA%ADp+1');
    expect(within(table).getByText('b.ts')).toBeInTheDocument();
    const crumbs = screen.getByRole('navigation', { name: 'Folder' });
    expect(within(crumbs).getByRole('link', { name: 'movies://' })).toHaveAttribute('href', '/vod/movies');
    expect(within(crumbs).getByRole('link', { name: 'Phim Hay' })).toHaveAttribute('href', '/vod/movies/Phim%20Hay');
    expect(within(crumbs).getByText('tập 1')).toHaveAttribute('aria-current', 'page');
    expect(
      screen.getByText(
        'This folder holds more than 1 entries; only the first 1 are listed. Move files into subfolders to see the rest.',
      ),
    ).toBeInTheDocument();
  });

  it('Use as input → #/new-stream?input=<mount>://<path>', async () => {
    await signInAs('editor');
    serve();
    const user = userEvent.setup();
    const { history } = renderUi(<Vod mount="movies" path="Phim Hay/tập 1" />);
    const link = await screen.findByRole('link', { name: 'Use as input: Phim Hay/tập 1/b.ts' });
    const href = link.getAttribute('href') ?? '';
    expect(href.startsWith('/new-stream?input=')).toBe(true);
    expect(new URLSearchParams(href.slice(href.indexOf('?'))).get('input')).toBe('movies://Phim Hay/tập 1/b.ts');
    await user.click(link);
    expect(history.at(-1)).toBe(href);
  });

  it('in the app, Use as input is a hash link', async () => {
    await signInAs('editor');
    serve();
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ToastProvider>
          <Router hook={useHashLocation}>
            <Vod mount="movies" />
          </Router>
        </ToastProvider>
      </QueryClientProvider>,
    );
    const link = await screen.findByRole('link', { name: 'Use as input: a.mp4' });
    expect(link).toHaveAttribute('href', `#/new-stream?input=${encodeURIComponent('movies://a.mp4')}`);
  });

  it('delete 409 vod_file_in_use names the streams', async () => {
    await signInAs('editor');
    const { calls } = serve((_url, init) =>
      init.method === 'DELETE'
        ? json(409, {
            error: {
              code: 'vod_file_in_use',
              message: 'the VOD file is in use by 2 streams; take it out of them first',
              errors: ['cam1', 'loop'],
            },
          })
        : undefined,
    );
    const user = userEvent.setup();
    renderUi(<Vod mount="movies" />);
    await user.click(await screen.findByRole('button', { name: 'Delete a.mp4' }));
    const dialog = screen.getByRole('dialog', { name: 'Delete movies://a.mp4?' });
    expect(dialog).toHaveTextContent('This can’t be undone.');
    await user.click(within(dialog).getByRole('button', { name: 'Delete' }));
    const alert = await within(dialog).findByRole('alert');
    expect(alert).toHaveTextContent(
      'movies://a.mp4 is in use, so it was not deleted. Take it out of their inputs first.',
    );
    expect(within(alert).getByText('Streams')).toBeInTheDocument();
    expect(within(alert).getByRole('link', { name: 'cam1' })).toHaveAttribute('href', '/streams/cam1');
    expect(within(alert).getByRole('link', { name: 'loop' })).toBeInTheDocument();
    const del = calls.find((c) => c.init.method === 'DELETE');
    expect(del?.url).toBe('http://10.0.0.5:8081/api/v1/vod/movies/files/a.mp4');
    expect(headerOf(del?.init ?? {}, 'If-Match')).toBe('"ea"');
  });

  it('a delete that succeeds says so; a 412 says the file changed', async () => {
    await signInAs('editor');
    let status = 204;
    serve((_url, init) =>
      init.method === 'DELETE'
        ? status === 204
          ? new Response(null, { status: 204 })
          : json(412, { error: { code: 'precondition_failed', message: 'x' } })
        : undefined,
    );
    const user = userEvent.setup();
    renderUi(<Vod mount="movies" />);
    await user.click(await screen.findByRole('button', { name: 'Delete a.mp4' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }));
    expect(await screen.findByText('Deleted movies://a.mp4')).toBeInTheDocument();
    status = 412;
    await user.click(screen.getByRole('button', { name: 'Delete a.mp4' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }));
    expect(await within(screen.getByRole('dialog')).findByRole('alert')).toHaveTextContent(
      'movies://a.mp4 changed since this page read it',
    );
  });

  it('only mount-relative paths are printed', async () => {
    await signInAs('editor');
    const { calls } = serve();
    const xhr = installXhr();
    const user = userEvent.setup();
    const { container } = renderUi(<Vod mount="movies" path="Phim Hay/tập 1" />);
    await screen.findByRole('table');
    // Every path shown is from the mount's root or in the input form: no
    // text starts a path at '/', and nothing names a host directory.
    const text = container.textContent ?? '';
    expect(text).not.toMatch(/(^|[\s(:])\/[^\s/]/);
    expect(text).toContain('movies://Phim Hay/tập 1/b.ts');
    // An upload goes to the mount-relative path, and the dialog names it in the input form.
    await user.click(screen.getByRole('button', { name: 'Upload a video' }));
    const dialog = screen.getByRole('dialog', { name: 'Upload a video to movies://Phim Hay/tập 1/' });
    await user.upload(within(dialog).getByLabelText('File'), new File(['G'], 'c.ts'));
    await user.click(within(dialog).getByRole('button', { name: 'Upload' }));
    expect(xhr.last().url).toBe('http://10.0.0.5:8081/api/v1/vod/movies/files/Phim%20Hay/t%E1%BA%ADp%201/c.ts');
    expect(within(dialog).getByText('movies://Phim Hay/tập 1/c.ts')).toBeInTheDocument();
    expect((dialog.textContent ?? '').match(/(^|[\s(:])\/[^\s/]/)).toBeNull();
    await act(async () => xhr.last().respond(201, { ...SUB.entries[0], name: 'c.ts' }));
    expect(screen.getByRole('status')).toHaveTextContent('Uploaded movies://Phim Hay/tập 1/c.ts');
    // Every request path is the API's, built from the mount and the path.
    for (const c of calls) expect(new URL(c.url).pathname.startsWith('/api/v1/vod')).toBe(true);
  });

  it('a replace sends the If-Match of the listed file; a new name If-None-Match *', async () => {
    await signInAs('editor');
    serve();
    const xhr = installXhr();
    const user = userEvent.setup();
    renderUi(<Vod mount="movies" />);
    await user.click(await screen.findByRole('button', { name: 'Replace a.mp4' }));
    let dialog = screen.getByRole('dialog', { name: 'Replace movies://a.mp4' });
    await user.upload(within(dialog).getByLabelText('File'), new File(['x'], 'whatever.mp4'));
    await user.click(within(dialog).getByRole('button', { name: 'Replace' }));
    expect(xhr.last().url).toBe('http://10.0.0.5:8081/api/v1/vod/movies/files/a.mp4');
    expect(xhr.last().headers['If-Match']).toBe('"ea"');
    await user.click(within(dialog).getByRole('button', { name: 'Cancel upload' }));
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    await user.click(screen.getByRole('button', { name: 'Upload a video' }));
    dialog = screen.getByRole('dialog');
    await user.upload(within(dialog).getByLabelText('File'), new File(['x'], 'new.mp4'));
    await user.clear(within(dialog).getByLabelText('Name'));
    await user.type(within(dialog).getByLabelText('Name'), 'season 2/new.mp4');
    await user.click(within(dialog).getByRole('button', { name: 'Upload' }));
    expect(xhr.last().url).toBe('http://10.0.0.5:8081/api/v1/vod/movies/files/season%202/new.mp4');
    expect(xhr.last().headers['If-None-Match']).toBe('*');
  });

  it('refuses before sending a path the server would refuse, a folder’s name and a file over 32 GiB', async () => {
    await signInAs('editor');
    serve();
    const xhr = installXhr();
    // The picker's accept list is a hint a user can override ("All files").
    const user = userEvent.setup({ applyAccept: false });
    renderUi(<Vod mount="movies" />);
    await user.click(await screen.findByRole('button', { name: 'Upload a video' }));
    const dialog = screen.getByRole('dialog');
    const name = () => within(dialog).getByLabelText('Name');
    await user.upload(within(dialog).getByLabelText('File'), new File(['x'], 'a.mkv'));
    await user.click(within(dialog).getByRole('button', { name: 'Upload' }));
    expect(name()).toHaveAccessibleDescription(/ends in \.mp4, \.m4v, \.mov or \.ts/);
    await user.clear(name());
    await user.type(name(), 'Phim Hay');
    await user.click(within(dialog).getByRole('button', { name: 'Upload' }));
    expect(name()).toHaveAccessibleDescription(/ends in/);
    const huge = new File(['x'], 'huge.mp4');
    Object.defineProperty(huge, 'size', { value: 33 * 2 ** 30 });
    await user.upload(within(dialog).getByLabelText('File'), huge);
    await user.clear(name());
    await user.type(name(), 'huge.mp4');
    await user.click(within(dialog).getByRole('button', { name: 'Upload' }));
    expect(within(dialog).getByLabelText('File')).toHaveAccessibleDescription(
      /This file is 33\.0 GiB, and a VOD file is at most 32 GiB\. Nothing was sent\./,
    );
    expect(xhr.count()).toBe(0);
  });

  it('a viewer reads and copies but gets no write control', async () => {
    await signInAs('viewer');
    serve();
    renderUi(<Vod mount="movies" />);
    const table = await screen.findByRole('table');
    expect(within(table).getByRole('button', { name: 'Copy movies://a.mp4' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Upload|Delete|Replace/ })).toBeNull();
    expect(screen.queryByRole('link', { name: /Use as input/ })).toBeNull();
  });

  it('a missing folder or a mount that cannot be opened is an error with Retry', async () => {
    await signInAs('viewer');
    serve((url) =>
      url.includes('/vod/clips/')
        ? json(503, { error: { code: 'unavailable', message: 'the directory of the VOD mount cannot be opened' } })
        : undefined,
    );
    renderUi(<Vod mount="clips" />);
    expect(await screen.findByRole('alert')).toHaveTextContent('the directory of the VOD mount cannot be opened');
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Folder' })).toBeInTheDocument();
  });

  it('an empty folder invites an upload', async () => {
    await signInAs('editor');
    serve((url) =>
      url.includes('/vod/movies/files')
        ? json(200, { mount: 'movies', dir: '', truncated: false, entries: [] })
        : undefined,
    );
    renderUi(<Vod mount="movies" />);
    expect(await screen.findByText(/This folder has no videos yet\. Upload one/)).toBeInTheDocument();
    expect(screen.getByText('Empty')).toBeInTheDocument();
  });
});

describe('VOD on Tabler', () => {
  it('a Library page header; the mounts in a flush card', async () => {
    await signInAs('viewer');
    serve();
    renderUi(<Vod />);
    const h1 = screen.getByRole('heading', { level: 1, name: 'VOD' });
    expect(h1.closest('.page-header')?.querySelector('.page-pretitle')).toHaveTextContent('Library');
    const table = await screen.findByRole('table', { name: 'VOD mounts' });
    expect(table).toHaveClass('card-table');
    expect(table.closest('.card')).not.toBeNull();
    expect(table.closest('.card-body')).toBeNull();
  });

  it('a folder: the path is an ol.breadcrumb in nav "Folder" in the card header, with the count and Upload', async () => {
    await signInAs('editor');
    serve();
    renderUi(<Vod mount="movies" path="Phim%20Hay/t%E1%BA%ADp%201" />);
    const table = await screen.findByRole('table', { name: 'Folder movies://Phim Hay/tập 1/' });
    const card = table.closest('.card') as HTMLElement;
    expect(table.closest('.card-body')).toBeNull();
    const header = card.querySelector(':scope > .card-header') as HTMLElement;
    const crumbs = within(header).getByRole('navigation', { name: 'Folder' });
    expect(crumbs.querySelector('ol')).toHaveClass('breadcrumb');
    expect(crumbs.querySelectorAll('li.breadcrumb-item')).toHaveLength(4);
    expect(crumbs.querySelector('li.breadcrumb-item.active')).toHaveTextContent('tập 1');
    expect(within(header).getByText('1 file')).toBeInTheDocument();
    expect(within(header).getByRole('button', { name: 'Upload a video' })).toBeInTheDocument();
  });

  it('in a subfolder the first row is "Parent folder", one level up; the root has none', async () => {
    await signInAs('viewer');
    serve();
    const deep = renderUi(<Vod mount="movies" path="Phim%20Hay/t%E1%BA%ADp%201" />);
    const table = await screen.findByRole('table', { name: 'Folder movies://Phim Hay/tập 1/' });
    const first = within(table).getAllByRole('row')[1] as HTMLElement;
    expect(within(first).getByRole('link', { name: 'Parent folder' })).toHaveAttribute(
      'href',
      '/vod/movies/Phim%20Hay',
    );
    deep.unmount();

    serve((url) =>
      url.includes('dir=Phim')
        ? json(200, { mount: 'movies', dir: 'Phim Hay', truncated: false, entries: [] })
        : undefined,
    );
    const one = renderUi(<Vod mount="movies" path="Phim%20Hay" />);
    const t1 = await screen.findByRole('table', { name: 'Folder movies://Phim Hay/' });
    expect(within(t1).getByRole('link', { name: 'Parent folder' })).toHaveAttribute('href', '/vod/movies');
    // An empty subfolder still says so under the parent row.
    expect(within(t1).getByText(/This folder has no videos yet/)).toBeInTheDocument();
    one.unmount();

    serve();
    renderUi(<Vod mount="movies" />);
    const root = await screen.findByRole('table', { name: 'Folder movies://' });
    expect(within(root).queryByRole('link', { name: 'Parent folder' })).toBeNull();
  });

  it('a hint under the folder table says how to watch a file', async () => {
    await signInAs('viewer');
    serve();
    renderUi(<Vod mount="movies" />);
    await screen.findByRole('table', { name: 'Folder movies://' });
    expect(screen.getByText("To watch a file, use it as a stream's input and open that stream.")).toHaveClass(
      'text-secondary',
    );
  });

  it('while the first read runs, five placeholder rows stand in, busy, hidden from screen readers', async () => {
    await signInAs('viewer');
    mockFetch(() => new Promise<Response>(() => {}));
    const mounts = renderUi(<Vod />);
    expect(await screen.findByText('Reading the VOD mounts…')).toHaveClass('visually-hidden');
    let ghosts = document.querySelectorAll('tr.table-ghost');
    expect(ghosts).toHaveLength(5);
    for (const g of ghosts) expect(g.closest('[aria-hidden="true"]')).not.toBeNull();
    expect(document.querySelector('[aria-busy="true"]')).not.toBeNull();
    mounts.unmount();

    renderUi(<Vod mount="movies" />);
    expect(await screen.findByText('Reading movies://…')).toBeInTheDocument();
    ghosts = document.querySelectorAll('tr.table-ghost');
    expect(ghosts).toHaveLength(5);
    // The folder's path is there before the list is.
    expect(screen.getByRole('navigation', { name: 'Folder' })).toBeInTheDocument();
  });
});

describe('VOD paths', () => {
  it('builds the console and API addresses per segment', () => {
    expect(vodHref('movies')).toBe('/vod/movies');
    expect(vodHref('movies', 'Phim Hay/tập 1')).toBe('/vod/movies/Phim%20Hay/t%E1%BA%ADp%201');
    expect(vodFilePath('movies', 'a b/c.mp4')).toBe('/api/v1/vod/movies/files/a%20b/c.mp4');
    expect(inputHref('movies://a b.mp4')).toBe('/new-stream?input=movies%3A%2F%2Fa%20b.mp4');
    expect(joinPath('', 'a.mp4')).toBe('a.mp4');
    expect(joinPath('x', 'a.mp4')).toBe('x/a.mp4');
  });

  it('vodPathProblem follows the server’s path rule', () => {
    expect(vodPathProblem('Phim Hay/tập 1.MP4')).toBeUndefined();
    expect(vodPathProblem('/a.mp4')).toMatch(/leading/);
    expect(vodPathProblem('a//b.mp4')).toMatch(/empty/);
    expect(vodPathProblem('a/')).toMatch(/empty/);
    expect(vodPathProblem('.hidden.mp4')).toMatch(/'\.'/);
    expect(vodPathProblem('a?.mp4')).toMatch(/%, \?/);
    expect(vodPathProblem('a‮.mp4')).toMatch(/invisible/);
    expect(vodPathProblem(`${'a/'.repeat(32)}b.mp4`)).toMatch(/32 parts/);
    expect(vodPathProblem(`${'a'.repeat(256)}.mp4`)).toMatch(/255 bytes/);
    expect(vodPathProblem(`${'abcdefgh/'.repeat(120)}b.mp4`)).toMatch(/1024 bytes/);
    expect(vodPathProblem('a.mkv')).toMatch(/ends in/);
  });
});
