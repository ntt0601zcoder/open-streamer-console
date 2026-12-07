import { afterEach, describe, expect, it } from 'vitest';
import { signOut } from '../api/session';
import { signInAs } from '../test/render';
import { keepRoute, peekKeptRoute, takeKeptRoute, takeSignOutReason } from './kept';

afterEach(() => {
  signOut('user');
  takeKeptRoute();
  takeSignOutReason();
});

describe('kept', () => {
  it('a route is kept once, never /login', () => {
    keepRoute('/login');
    expect(peekKeptRoute()).toBeNull();
    keepRoute('/sessions');
    expect(takeKeptRoute()).toBe('/sessions');
    expect(takeKeptRoute()).toBeNull();
  });

  it('the sign-out reason is said once, and a new sign-in forgets it', async () => {
    await signInAs('editor');
    signOut('idle');
    expect(takeSignOutReason()).toBe('idle');
    expect(takeSignOutReason()).toBeNull();
    await signInAs('editor');
    signOut('expired');
    await signInAs('editor');
    expect(takeSignOutReason()).toBeNull();
  });

  it('a chosen sign-out drops the kept route; an expiry keeps it', async () => {
    await signInAs('editor');
    keepRoute('/events');
    signOut('expired');
    expect(peekKeptRoute()).toBe('/events');
    await signInAs('editor');
    signOut('switch');
    expect(peekKeptRoute()).toBeNull();
  });
});
