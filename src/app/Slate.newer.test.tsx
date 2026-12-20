import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { signOut } from '../api/session';
import { renderUi, signInAs } from '../test/render';
import { Slate } from './Slate';

// The console here is 2.0.1, a patch ahead of the 2.0.0 the test server reports.
vi.mock('./version', async (importOriginal) => ({ ...(await importOriginal<object>()), CONSOLE_VERSION: '2.0.1' }));

afterEach(() => signOut('user'));

const noop = () => {};
const LISTED = { name: 'Lab', url: 'http://10.0.0.5:8081', sameOrigin: false, kind: 'listed' } as const;

describe('Slate, a console newer than its server', () => {
  it('the menu has a softer note, and the toggle no warning mark', async () => {
    const user = userEvent.setup();
    const s = await signInAs('editor', LISTED, { version: '2.0.0' });
    renderUi(<Slate session={s} page="Streams" navId="nav" navOpen={false} onNavToggle={noop} onSettings={noop} />);
    const menu = screen.getByRole('button', { name: /^User menu/ });
    expect(menu).not.toHaveAccessibleName(/versions differ/);
    expect(menu.querySelector('.slate-mismatch')).toBeNull();
    await user.click(menu);
    expect(screen.getByText('This console is newer than the server: some actions may not work.')).toHaveClass(
      'menu-newer',
    );
    expect(screen.queryByText(/versions differ/)).toBeNull();
  });

  it('a server ahead of the console gets no note', async () => {
    const user = userEvent.setup();
    const s = await signInAs('editor', LISTED, { version: '2.1.0' });
    renderUi(<Slate session={s} page="Streams" navId="nav" navOpen={false} onNavToggle={noop} onSettings={noop} />);
    await user.click(screen.getByRole('button', { name: /^User menu/ }));
    expect(screen.queryByText(/newer than the server/)).toBeNull();
  });
});
