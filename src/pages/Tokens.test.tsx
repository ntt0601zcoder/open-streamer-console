import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { signOut } from '../api/session';
import { json, mockFetch } from '../test/http';
import { renderUi, signInAs } from '../test/render';
import { Tokens } from './Tokens';

afterEach(() => signOut('user'));

describe('Tokens', () => {
  it("the token role's landing renders the dialog inline", async () => {
    await signInAs('token', undefined, { streams: ['cam1', 'cam2'], endpoints: { http: 8080 } });
    mockFetch(() => json(200, { token: '1796123600.SECRETSIG', expires_at: '2026-12-07T11:00:00Z' }));
    const user = userEvent.setup();
    renderUi(<Tokens />);
    expect(screen.getByRole('heading', { level: 1, name: 'Tokens' })).toBeInTheDocument();
    // Inline: a region of the page, not a modal.
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('region', { name: 'Mint a token' })).toBeInTheDocument();
    expect(screen.getByText(/You can mint play tokens for cam1 and cam2/)).toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: /Publish/ })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Mint' }));
    expect(await screen.findByText('1796123600.SECRETSIG')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.queryByText('1796123600.SECRETSIG')).toBeNull();
    expect(screen.getByRole('button', { name: 'Mint' })).toBeInTheDocument();
  });

  it('an editor gets the same form, with publish', async () => {
    await signInAs('editor', undefined, { streams: null });
    renderUi(<Tokens />);
    expect(screen.getByRole('region', { name: 'Mint a token' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /Publish/ })).toBeInTheDocument();
    expect(screen.getByText(/play and publish tokens for every stream/)).toBeInTheDocument();
  });

  it('the mint form sits in a card under the Admin pretitle', async () => {
    await signInAs('editor', undefined, { streams: null });
    renderUi(<Tokens />);
    const h1 = screen.getByRole('heading', { level: 1, name: 'Tokens' });
    expect(h1).toHaveClass('page-title');
    expect(h1.closest('.page-header')?.querySelector('.page-pretitle')).toHaveTextContent('Admin');
    const card = screen.getByRole('region', { name: 'Mint a token' });
    expect(card).toHaveClass('card');
    expect(within(card).getByRole('heading', { level: 2, name: 'Mint a token' })).toHaveClass('card-title');
    expect(within(card).getByRole('button', { name: 'Mint' })).toBeInTheDocument();
    // The radios keep their names.
    expect(within(card).getByRole('radio', { name: 'Play' })).toBeChecked();
    expect(within(card).getByRole('radio', { name: 'Publish' })).not.toBeChecked();
  });
});
