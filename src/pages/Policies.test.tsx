import { screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { signOut } from '../api/session';
import { policyServer } from '../test/policyServer';
import { renderUi, signInAs } from '../test/render';
import { Policies } from './Policies';

// The page's chunk never arrives: only the fallback shows.
vi.mock('../features/policies/PoliciesPage', () => ({
  default: () => {
    throw new Promise(() => {});
  },
}));

afterEach(() => signOut('user'));

const heads = () => [...document.querySelectorAll('th')].map((th) => th.textContent);

describe('Policies, while its chunk loads', () => {
  it("has the page's header and an editor's columns, so nothing moves when it arrives", async () => {
    await signInAs('editor');
    policyServer();
    renderUi(<Policies />, { path: '/policies' });
    expect(screen.getByRole('heading', { level: 1, name: 'Playback policies' })).toBeInTheDocument();
    expect(screen.getByText(/^Rules that decide who may play a stream/)).toBeInTheDocument();
    expect(screen.getByText('Reading the policies…')).toBeInTheDocument();
    expect(heads()).toEqual(['Code', 'Name', 'Token', 'Rules', 'Actions']);
  });

  it('has no Actions column for a viewer', async () => {
    await signInAs('viewer');
    policyServer();
    renderUi(<Policies />, { path: '/policies' });
    expect(heads()).toEqual(['Code', 'Name', 'Token', 'Rules']);
  });
});
