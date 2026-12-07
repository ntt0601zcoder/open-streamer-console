// @vitest-environment-options {"url": "https://console.example/console/"}
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { currentSession, signOut } from '../api/session';
import { json, ME, mockFetch } from '../test/http';
import { renderUi } from '../test/render';
import { Login } from './Login';

afterEach(() => {
  signOut('user');
  localStorage.clear();
});

const STANDALONE = { mode: 'standalone', version: '2.0.0', servers: [{ name: 'Lab', url: 'http://10.0.0.5:8081' }] };

describe('Login from an https page', () => {
  it('an http:// server gets the mixed-content message, with no request to it', async () => {
    const { calls } = mockFetch((url) => (url.endsWith('/config.json') ? json(200, STANDALONE) : json(200, ME)));
    const user = userEvent.setup();
    renderUi(<Login />);
    const picker = screen.getByRole('combobox', { name: 'Server' });
    await waitFor(() => expect(within(picker).queryByText('Loading the server list…')).toBeNull());
    // config.json is read next to the page, under /console/.
    expect(calls[0]?.url).toBe('https://console.example/console/config.json');
    // The warning follows the target server, not the https page.
    expect(screen.getByText('Not encrypted: your password crosses the network in clear.')).toBeInTheDocument();
    await user.type(screen.getByLabelText('User name'), 'alice');
    await user.type(screen.getByLabelText('Password'), 'pw');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      "This console is served over HTTPS, so the browser won't connect to an http:// server.",
    );
    expect(calls.filter((c) => c.url.includes('/api/v1/me'))).toHaveLength(0);
    expect(currentSession()).toBeNull();
  });
});
