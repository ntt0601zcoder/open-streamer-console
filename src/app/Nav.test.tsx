import { screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { signOut } from '../api/session';
import { renderUi, signInAs } from '../test/render';
import { Nav } from './Nav';

afterEach(() => signOut('user'));

const labels = () =>
  within(screen.getByRole('navigation', { name: 'Main' }))
    .getAllByRole('link')
    .map((a) => a.textContent);

describe('Nav', () => {
  it('an editor sees every page, Config included', async () => {
    const s = await signInAs('editor');
    renderUi(<Nav role={s.role} />);
    expect(labels()).toEqual([
      'Rundown',
      'Streams',
      'Sessions',
      'Tokens',
      'Assets',
      'VOD',
      'Events',
      'Webhooks',
      'Metrics',
      'Config',
    ]);
  });

  it('a viewer sees no Tokens and no Config', async () => {
    const s = await signInAs('viewer');
    renderUi(<Nav role={s.role} />);
    expect(labels()).not.toContain('Tokens');
    expect(labels()).not.toContain('Config');
  });

  it('a token user sees Tokens only', async () => {
    const s = await signInAs('token');
    renderUi(<Nav role={s.role} />, { path: '/tokens' });
    expect(labels()).toEqual(['Tokens']);
    expect(screen.getByRole('link', { name: 'Tokens' })).toHaveAttribute('aria-current', 'page');
  });

  it('marks the current section, a stream detail under Streams', async () => {
    const s = await signInAs('editor');
    renderUi(<Nav role={s.role} />, { path: '/streams/cam1' });
    expect(screen.getByRole('link', { name: 'Streams' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Rundown' })).not.toHaveAttribute('aria-current');
  });
});
