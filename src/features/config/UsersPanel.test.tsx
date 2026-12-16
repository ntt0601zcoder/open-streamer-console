import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NO_SECURE_CONTEXT } from '../../lib/pbkdf2';
import { EXAMPLE_CONFIG, HASH_OTHER } from '../../test/config';
import { renderUi } from '../../test/render';
import { outline } from './outline';
import { UsersPanel } from './UsersPanel';

// Hashing runs PBKDF2 at 600000 iterations, slow under the parallel suite's load.
vi.setConfig({ testTimeout: 15_000 });

const PASSWORD = 'console-test-password';

function Harness({ initial = EXAMPLE_CONFIG, seen }: { initial?: string; seen?: (t: string) => void }) {
  const [text, setText] = useState(initial);
  return (
    <UsersPanel
      text={text}
      users={outline(text).filter((o) => o.kind === 'user')}
      onChange={(t) => {
        seen?.(t);
        setText(t);
      }}
      onJump={() => {}}
    />
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('UsersPanel', () => {
  it('lists name, role, streams', () => {
    renderUi(<Harness />);
    const rows = screen.getAllByRole('row').slice(1);
    const cells = rows.map((r) =>
      within(r)
        .getAllByRole('cell')
        .map((c) => c.textContent),
    );
    expect(rows.map((r) => within(r).getByRole('rowheader').textContent)).toEqual([
      'ops (go to it in the text)',
      'grafana (go to it in the text)',
      'minter (go to it in the text)',
    ]);
    // A phone scrolls the table inside its box, never the page.
    expect(screen.getByRole('table', { name: 'Users' }).parentElement).toHaveClass('table-responsive', 'table-wrap');
    expect(cells.map((c) => c.slice(0, 2))).toEqual([
      ['editor', 'Any stream'],
      ['viewer', '—'],
      ['token', 'cam1, lobby'],
    ]);
  });

  it('Add user hashes and inserts; the password field is cleared on close', async () => {
    const user = userEvent.setup();
    const seen = vi.fn();
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    renderUi(<Harness seen={seen} />);

    // Typed, then cancelled: nothing changes, and the password is gone from the page.
    await user.click(screen.getByRole('button', { name: 'Add user' }));
    await user.type(screen.getByLabelText('Password'), PASSWORD);
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.body.innerHTML).not.toContain(PASSWORD);

    await user.click(screen.getByRole('button', { name: 'Add user' }));
    expect(screen.getByLabelText('Password')).toHaveValue('');
    await user.type(screen.getByLabelText('User name'), 'noc');
    await user.click(screen.getByRole('radio', { name: /Token/ }));
    await user.type(screen.getByLabelText('Streams it may mint for'), 'cam1, cam-2');
    await user.type(screen.getByLabelText('Password'), PASSWORD);
    await user.type(screen.getByLabelText('Repeat the password'), PASSWORD);
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Add user' }));

    await waitFor(() => expect(seen).toHaveBeenCalledTimes(1), { timeout: 5000 });
    const text = seen.mock.calls[0]?.[0] as string;
    expect(text).toMatch(
      /\n {2}- name: noc\n {4}role: token\n {4}streams: \[cam1, cam-2\]\n {4}password: "pbkdf2-sha256\$600000\$[A-Za-z0-9+/]{22}\$[A-Za-z0-9+/]{43}"\n/,
    );
    expect(text).not.toContain(PASSWORD);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.body.innerHTML).not.toContain(PASSWORD);
    expect(screen.getByRole('rowheader', { name: /noc/ })).toBeInTheDocument();
    // Hashed here: nothing was sent anywhere.
    expect(fetchSpy).not.toHaveBeenCalled();

    // Opened again, every field starts empty.
    await user.click(screen.getAllByRole('button', { name: 'Add user' })[0] as HTMLElement);
    expect(screen.getByLabelText('User name')).toHaveValue('');
    expect(screen.getByLabelText('Password')).toHaveValue('');
    expect(screen.getByLabelText('Repeat the password')).toHaveValue('');
  });

  it('while a dialog is open the typed password is in no markup and no attribute', async () => {
    const user = userEvent.setup();
    renderUi(<Harness />);
    for (const open of ['Add user', 'Change password of ops']) {
      await user.click(screen.getAllByRole('button', { name: open })[0] as HTMLElement);
      await user.type(screen.getByLabelText('Password'), PASSWORD);
      await user.type(screen.getByLabelText('Repeat the password'), PASSWORD);
      expect(screen.getByLabelText('Password')).toHaveValue(PASSWORD);
      expect(document.body.innerHTML).not.toContain(PASSWORD);
      const attrs = [...document.querySelectorAll('*')].flatMap((el) => [...el.attributes].map((a) => a.value));
      expect(attrs.some((v) => v.includes(PASSWORD))).toBe(false);
      await user.click(screen.getByRole('button', { name: 'Cancel' }));
    }
  });

  it('streams offered for token and editor users', async () => {
    const user = userEvent.setup();
    renderUi(<Harness />);
    await user.click(screen.getByRole('button', { name: 'Add user' }));
    expect(screen.getByRole('radio', { name: /Viewer/ })).toBeChecked();
    expect(screen.queryByLabelText('Streams it may mint for')).toBeNull();
    await user.click(screen.getByRole('radio', { name: /Editor/ }));
    expect(screen.getByLabelText('Streams it may mint for')).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: /Token/ }));
    expect(screen.getByLabelText('Streams it may mint for')).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: /Viewer/ }));
    expect(screen.queryByLabelText('Streams it may mint for')).toBeNull();
  });

  it('refuses a short password, a mismatch, a taken or bad name and a bad stream, before hashing', async () => {
    const user = userEvent.setup();
    const seen = vi.fn();
    renderUi(<Harness seen={seen} />);
    await user.click(screen.getByRole('button', { name: 'Add user' }));
    await user.type(screen.getByLabelText('User name'), 'ops');
    await user.click(screen.getByRole('radio', { name: /Editor/ }));
    await user.type(screen.getByLabelText('Streams it may mint for'), 'cam1 Cam2');
    await user.type(screen.getByLabelText('Password'), 'elevenbytes');
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Add user' }));
    expect(screen.getByText('A user named ops exists.')).toBeInTheDocument();
    expect(screen.getByText('Cam2 is not a stream name.')).toBeInTheDocument();
    expect(screen.getByText('A password is at least 12 bytes.')).toBeInTheDocument();
    expect(screen.getByLabelText('Password')).toHaveAttribute('aria-invalid', 'true');

    await user.clear(screen.getByLabelText('User name'));
    await user.type(screen.getByLabelText('User name'), 'Bad Name');
    await user.clear(screen.getByLabelText('Streams it may mint for'));
    await user.type(screen.getByLabelText('Streams it may mint for'), 'cam1 cam1');
    await user.clear(screen.getByLabelText('Password'));
    await user.type(screen.getByLabelText('Password'), PASSWORD);
    await user.type(screen.getByLabelText('Repeat the password'), `${PASSWORD}!`);
    expect(screen.getByText(/A user name is 1 to 32/)).toBeInTheDocument();
    expect(screen.getByText('cam1 is listed twice.')).toBeInTheDocument();
    expect(screen.getByText("The two passwords don't match.")).toBeInTheDocument();
    expect(seen).not.toHaveBeenCalled();
  });

  it('a Windows device name is no stream name (spec.ValidName)', async () => {
    const user = userEvent.setup();
    renderUi(<Harness />);
    await user.click(screen.getByRole('button', { name: 'Add user' }));
    await user.click(screen.getByRole('radio', { name: /Token/ }));
    await user.type(screen.getByLabelText('Streams it may mint for'), 'cam1 lpt3');
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Add user' }));
    expect(screen.getByText('lpt3 is not a stream name.')).toBeInTheDocument();
  });

  it("Change password replaces only that user's hash", async () => {
    const user = userEvent.setup();
    const seen = vi.fn();
    renderUi(<Harness seen={seen} />);
    const change = screen.getByRole('button', { name: 'Change password of grafana' });
    // The visible word is short enough for the side column at 1200 px; the name holds it (2.5.3).
    expect(change).toHaveTextContent(/^Password$/);
    await user.click(change);
    expect(screen.getByRole('dialog', { name: 'Change password of grafana' })).toBeInTheDocument();
    await user.type(screen.getByLabelText('Password'), PASSWORD);
    await user.type(screen.getByLabelText('Repeat the password'), PASSWORD);
    await user.click(screen.getByRole('button', { name: 'Change password' }));
    await waitFor(() => expect(seen).toHaveBeenCalledTimes(1), { timeout: 5000 });
    const text = seen.mock.calls[0]?.[0] as string;
    const changed = text.split('\n').filter((l, i) => l !== EXAMPLE_CONFIG.split('\n')[i]);
    expect(changed).toHaveLength(1);
    expect(changed[0]).toMatch(/^ {4}password: "pbkdf2-sha256\$600000\$/);
    expect(changed[0]).not.toContain(HASH_OTHER);
    expect(text).not.toContain(PASSWORD);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('without a secure context both are off with the CLI as the way, and nothing is sent (P-9)', async () => {
    vi.stubGlobal('isSecureContext', false);
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    renderUi(<Harness />);
    expect(screen.getByText(NO_SECURE_CONTEXT)).toBeInTheDocument();
    const add = screen.getByRole('button', { name: 'Add user' });
    expect(add).toBeDisabled();
    expect(add).toHaveAccessibleDescription(NO_SECURE_CONTEXT);
    for (const b of screen.getAllByRole('button', { name: /Change password of/ })) expect(b).toBeDisabled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('a page that loses crypto.subtle after opening the dialog says so and keeps the text', async () => {
    const user = userEvent.setup();
    const seen = vi.fn();
    renderUi(<Harness seen={seen} />);
    await user.click(screen.getByRole('button', { name: 'Change password of ops' }));
    vi.stubGlobal('isSecureContext', false);
    await user.type(screen.getByLabelText('Password'), PASSWORD);
    await user.type(screen.getByLabelText('Repeat the password'), PASSWORD);
    await user.click(screen.getByRole('button', { name: 'Change password' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(NO_SECURE_CONTEXT);
    expect(seen).not.toHaveBeenCalled();
    // Refused, and the inputs no longer hold it.
    expect(screen.getByLabelText('Password')).toHaveValue('');
    expect(screen.getByLabelText('Repeat the password')).toHaveValue('');
  });

  it('a config with no users says so', () => {
    renderUi(<Harness initial={'streams: []\n'} />);
    expect(screen.getByText('No users in the config text.')).toBeInTheDocument();
  });
});
