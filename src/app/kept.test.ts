import { afterEach, describe, expect, it } from 'vitest';
import { signOut } from '../api/session';
import { SERVER } from '../test/http';
import { signInAs } from '../test/render';
import { clearKeptRoute, keepRoute, keptRouteFor, peekKeptRoute, peekSignOutReason } from './kept';

const OTHER = { name: 'Other', url: 'http://10.0.0.6:8081', sameOrigin: false, kind: 'listed' as const };

afterEach(() => {
  signOut('user');
  clearKeptRoute();
});

describe('kept', () => {
  it('reads never consume; clearKeptRoute does; /login is never kept', () => {
    keepRoute('/login');
    expect(peekKeptRoute()).toBeNull();
    keepRoute('/sessions');
    expect(peekKeptRoute()).toBe('/sessions');
    expect(peekKeptRoute()).toBe('/sessions');
    clearKeptRoute();
    expect(peekKeptRoute()).toBeNull();
  });

  it('the sign-out reason reads the same until the next sign-in clears it', async () => {
    await signInAs('editor');
    signOut('idle');
    expect(peekSignOutReason()).toBe('idle');
    expect(peekSignOutReason()).toBe('idle');
    await signInAs('editor');
    expect(peekSignOutReason()).toBeNull();
  });

  it('a chosen sign-out drops the kept route; an expiry keeps it', async () => {
    await signInAs('editor');
    signOut('expired');
    keepRoute('/events');
    expect(peekKeptRoute()).toBe('/events');
    await signInAs('editor');
    signOut('switch');
    expect(peekKeptRoute()).toBeNull();
  });

  it('a kept route belongs to the server it was kept on', async () => {
    await signInAs('editor', SERVER);
    signOut('expired');
    keepRoute('/events');
    expect(keptRouteFor(SERVER.url)).toBe('/events');
    expect(keptRouteFor(OTHER.url)).toBeNull();
  });
});
