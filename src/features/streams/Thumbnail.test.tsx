import { screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { signOut } from '../../api/session';
import { headerOf, json, mockFetch } from '../../test/http';
import { renderUi, signInAs } from '../../test/render';
import { Thumbnail } from './Thumbnail';

afterEach(() => signOut('user'));

function urlApi() {
  let n = 0;
  const create = vi.fn(() => `blob:thumb-${++n}`);
  const revoke = vi.fn();
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, writable: true, value: create });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, writable: true, value: revoke });
  return { create, revoke };
}

describe('Thumbnail', () => {
  it('blob fetched with auth, object URL revoked on unmount', async () => {
    await signInAs('viewer');
    const { create, revoke } = urlApi();
    const { calls } = mockFetch(
      () => new Response(new Blob(['jpeg'], { type: 'image/jpeg' }), { headers: { 'Content-Type': 'image/jpeg' } }),
    );
    const { unmount } = renderUi(<Thumbnail name="cam1" intervalSec={10} />);
    const img = await screen.findByRole('img', { name: 'The latest thumbnail of cam1' });
    expect(img).toHaveAttribute('src', 'blob:thumb-1');
    expect(new URL(calls[0]?.url ?? '').pathname).toBe('/api/v1/streams/cam1/thumbnail.jpg');
    expect(headerOf(calls[0]?.init ?? {}, 'Authorization')).toMatch(/^Basic /);
    expect(create).toHaveBeenCalledTimes(1);
    unmount();
    expect(revoke).toHaveBeenCalledWith('blob:thumb-1');
  });

  it('a 404 says there is no thumbnail yet', async () => {
    await signInAs('viewer');
    urlApi();
    mockFetch(() => json(404, { error: { code: 'not_found', message: 'no thumbnail' } }));
    renderUi(<Thumbnail name="cam1" intervalSec={10} />);
    expect(await screen.findByText('No thumbnail yet.')).toBeInTheDocument();
  });

  it('reads again after the interval and revokes the URL it replaces', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      await signInAs('viewer');
      const { revoke } = urlApi();
      mockFetch(() => new Response(new Blob(['jpeg']), { headers: { 'Content-Type': 'image/jpeg' } }));
      renderUi(<Thumbnail name="cam1" intervalSec={1} />);
      await screen.findByRole('img');
      await vi.advanceTimersByTimeAsync(5_000);
      await waitFor(() => expect(screen.getByRole('img')).toHaveAttribute('src', 'blob:thumb-2'));
      expect(revoke).toHaveBeenCalledWith('blob:thumb-1');
    } finally {
      vi.useRealTimers();
    }
  });
});
