import { act, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { signOut } from '../../api/session';
import { hangUntilAborted, json, mockFetch } from '../../test/http';
import { renderUi, signInAs } from '../../test/render';
import { AssetPreview } from './AssetPreview';

function urlApi() {
  let n = 0;
  const create = vi.fn(() => `blob:asset-${++n}`);
  const revoke = vi.fn();
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, writable: true, value: create });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, writable: true, value: revoke });
  return { create, revoke };
}

const png = () => new Response(new Blob(['png'], { type: 'image/png' }), { headers: { 'Content-Type': 'image/png' } });

afterEach(() => signOut('user'));

describe('AssetPreview', () => {
  it('fetches once, revokes and aborts on unmount and on a name change', async () => {
    await signInAs('editor');
    const { create, revoke } = urlApi();
    const signals: AbortSignal[] = [];
    const { calls } = mockFetch((url, init) => {
      if (init.signal) signals.push(init.signal);
      return url.endsWith('/slow.png') ? hangUntilAborted(init) : png();
    });
    const r = renderUi(<AssetPreview name="logo.png" size={96} />);
    await waitFor(() => expect(document.querySelector('.asset-preview img')).toHaveAttribute('src', 'blob:asset-1'));
    const img = document.querySelector('.asset-preview img') as HTMLImageElement;
    // Decorative: the select beside it names the asset.
    expect(img).toHaveAttribute('alt', '');
    expect(calls.filter((c) => c.url.endsWith('/api/v1/assets/logo.png'))).toHaveLength(1);
    expect(create).toHaveBeenCalledTimes(1);

    r.rerender(<AssetPreview name="slow.png" size={96} />);
    await waitFor(() => expect(revoke).toHaveBeenCalledWith('blob:asset-1'));
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/api/v1/assets/slow.png'))).toBe(true));
    r.unmount();
    expect(signals.at(-1)?.aborted).toBe(true);
    expect(calls).toHaveLength(2);
  });

  it('a 404 says "Not in Assets"', async () => {
    await signInAs('editor');
    urlApi();
    mockFetch(() => json(404, { error: { code: 'not_found', message: 'no such asset' } }));
    renderUi(<AssetPreview name="gone.png" size={96} />);
    expect(await screen.findByText('Not in Assets')).toBeInTheDocument();
    expect(document.querySelector('.asset-preview img')).toBeNull();
  });

  it('with fetch off, it shows the placeholder and asks for nothing', async () => {
    await signInAs('editor');
    urlApi();
    const { calls } = mockFetch(() => png());
    renderUi(<AssetPreview name="logo.png" size={96} fetch={false} />);
    expect(screen.getByText('Not in Assets')).toBeInTheDocument();
    expect(calls).toHaveLength(0);
  });

  it('lazy: nothing is read until it is on screen; a new version (a replace) reads it again', async () => {
    await signInAs('editor');
    const { revoke } = urlApi();
    let show: () => void = () => {};
    let observed = 0;
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(cb: IntersectionObserverCallback) {
          show = () =>
            cb([{ isIntersecting: true } as IntersectionObserverEntry], this as unknown as IntersectionObserver);
        }
        observe() {
          observed++;
        }
        disconnect() {}
      },
    );
    const { calls } = mockFetch(() => png());
    const r = renderUi(<AssetPreview name="logo.png" size={48} lazy version='"e1"' />);
    expect(observed).toBe(1);
    expect(document.querySelector('.asset-preview')).toHaveAttribute('data-state', 'loading');
    expect(calls).toHaveLength(0);
    act(() => show());
    await waitFor(() => expect(document.querySelector('.asset-preview img')).toHaveAttribute('src', 'blob:asset-1'));
    expect(calls).toHaveLength(1);
    r.rerender(<AssetPreview name="logo.png" size={48} lazy version='"e2"' />);
    await waitFor(() => expect(document.querySelector('.asset-preview img')).toHaveAttribute('src', 'blob:asset-2'));
    expect(revoke).toHaveBeenCalledWith('blob:asset-1');
    expect(calls).toHaveLength(2);
    vi.unstubAllGlobals();
  });
});
