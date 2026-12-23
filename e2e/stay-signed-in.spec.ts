import type { Page } from '@playwright/test';
import {
  consoleUrl,
  creds,
  expect,
  fillSignIn,
  go,
  hasLogin,
  isKept,
  keptToken,
  menu,
  mode,
  serverAddress,
  serverUrl,
  sessionKey,
  signIn,
  test,
} from './fixtures';

/**
 * The console stays signed in (R-CN7 as amended 2026-12-23), on a server
 * with POST /api/v1/login: v2.0.2. On an older one this file skips and
 * older-server.spec.ts checks that a reload signs out. A changed password
 * is in config.spec.ts, which runs alone: an edit of the users ends every
 * event feed.
 */
test.beforeEach(async () => {
  test.skip(!(await hasLogin()), 'the server has no login: it is older than v2.0.2');
});
test.use({ who: 'none' });

const user = (page: Page) => page.locator('.slate-username');
const heading = (page: Page) => page.getByRole('heading', { name: 'Sign in' });

/**
 * The status of a call with a login session's token. It is Node's fetch, as
 * a call of Playwright's that fails prints its headers.
 */
async function callWith(token: string, method: 'GET' | 'POST', path: string): Promise<number> {
  const res = await fetch(serverUrl() + path, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'X-Requested-By': 'openstreamer-console-e2e' },
  });
  await res.body?.cancel();
  return res.status;
}
const meWith = (token: string) => callWith(token, 'GET', '/api/v1/me');

test('a reload and a new tab stay signed in, at the address, and the password is sent once', async ({ page }) => {
  const editor = creds('editor');
  const sent: string[] = [];
  page.context().on('request', (r) => {
    const basic = (r.headers().authorization ?? '').startsWith('Basic ');
    if (basic) sent.push(new URL(r.url()).pathname);
  });
  await signIn(page, 'editor');
  await go(page, '/sessions?stream=cam1');
  await expect(page.getByRole('textbox', { name: 'Stream' })).toHaveValue('cam1');

  // Neither the sign-in form nor its address shows on the way.
  const seen: string[] = [];
  page.on('framenavigated', (f) => seen.push(f.url()));
  await page.reload();
  await expect(user(page)).toHaveText(editor.user);
  await expect(page.getByRole('textbox', { name: 'Stream' })).toHaveValue('cam1');
  await expect(page).toHaveURL(/#\/sessions\?stream=cam1$/);
  expect(seen.filter((u) => u.includes('#/login'))).toEqual([]);

  const second = await page.context().newPage();
  await second.goto(`${consoleUrl()}#/streams`);
  await expect(user(second)).toHaveText(editor.user);
  await expect(second.getByRole('heading', { level: 1, name: 'Streams' })).toBeVisible();
  // Once per try of the sign-in: a throttled one is tried again.
  expect(new Set(sent)).toEqual(new Set(['/api/v1/login']));
  expect(await page.evaluate(() => Object.keys(window.localStorage).sort())).toEqual(['osc.prefs', sessionKey()]);
});

test('Sign out in one tab signs out the other, and ends the session on the server', async ({ page }) => {
  await signIn(page, 'viewer');
  const token = await keptToken(page);
  expect(await meWith(token)).toBe(200);
  const second = await page.context().newPage();
  await second.goto(`${consoleUrl()}#/streams`);
  await expect(user(second)).toHaveText(creds('viewer').user);

  const logout = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/v1/logout');
  await menu(page, 'Sign out');
  expect((await logout).status()).toBe(204);
  await expect(heading(page)).toBeVisible();
  await expect(second.getByText('You were signed out in another tab.')).toBeVisible();
  await expect(second.locator('.slate')).toHaveCount(0);
  expect(await isKept(second)).toBe(false);
  expect(await meWith(token)).toBe(401);
  await second.reload();
  await expect(heading(second)).toBeVisible();
});

test('a session the server ended goes to sign-in, open or reloaded, and comes back to the address', async ({
  page,
}) => {
  const viewer = creds('viewer');
  /** Ends the session behind the console's back, as its limits do. */
  const end = async (token: string) => expect(await callWith(token, 'POST', '/api/v1/logout')).toBe(204);
  const refused = page.getByText('You were signed out: the server no longer accepts your sign-in.');

  // Open: the page's own polling, or its event feed, finds out.
  await signIn(page, 'viewer');
  await go(page, '/sessions?stream=cam1');
  // A second tab says the same reason, whichever of the two finds out first.
  const second = await page.context().newPage();
  await second.goto(`${consoleUrl()}#/streams`);
  await expect(user(second)).toHaveText(viewer.user);
  await end(await keptToken(page));
  await expect(refused).toBeVisible({ timeout: 45_000 });
  await expect(second.getByText('You were signed out: the server no longer accepts your sign-in.')).toBeVisible();
  await second.close();
  expect(await isKept(page)).toBe(false);
  await fillSignIn(page, viewer, { address: null });
  await expect(page).toHaveURL(/#\/sessions\?stream=cam1$/, { timeout: 30_000 });

  // At load: the check with /me. No page is open as the session ends, or its
  // own polling could find out first, and take the reason with it.
  await expect(user(page)).toHaveText(viewer.user);
  const token = await keptToken(page);
  const address = page.url();
  await page.goto('about:blank');
  await end(token);
  await page.goto(address);
  await expect(refused).toBeVisible();
  expect(await isKept(page)).toBe(false);
});

test('an entry past its end, or idle for longer than the limit, starts signed out', async ({ page }) => {
  /** Moves a time of the kept entry back by ms, as if the browser had been closed meanwhile. */
  const back = (field: 'expires' | 'active', ms: number) =>
    page.evaluate(
      ([key, f, by]) => {
        const e = JSON.parse(window.localStorage.getItem(key) ?? '{}') as Record<string, number>;
        e[f] = (e[f] ?? 0) - by;
        window.localStorage.setItem(key, JSON.stringify(e));
      },
      [sessionKey(), field, ms] as const,
    );
  await signIn(page, 'viewer');
  await back('expires', 8 * 86_400_000);
  await page.reload();
  await expect(heading(page)).toBeVisible();
  expect(await isKept(page)).toBe(false);

  await signIn(page, 'viewer');
  await menu(page, 'Settings');
  const settings = page.getByRole('dialog', { name: 'Settings' });
  await settings.getByLabel('Sign out after inactivity').selectOption('15');
  await settings.getByRole('button', { name: 'Close' }).click();
  await back('active', 14 * 60_000);
  await page.reload();
  await expect(user(page)).toHaveText(creds('viewer').user);
  await back('active', 16 * 60_000);
  await page.reload();
  await expect(page.getByText('You were signed out after 15 minutes without activity.')).toBeVisible();
  expect(await isKept(page)).toBe(false);
});

test('the server away at a reload: the session stays, and Continue as takes it up', async ({ page }) => {
  await signIn(page, 'viewer');
  await go(page, '/sessions?stream=cam1');
  const me = (url: URL) => url.pathname === '/api/v1/me';
  await page.route(me, (r) => r.abort());
  await page.reload();
  await expect(page.getByRole('alert')).toContainText("Can't reach");
  const again = page.getByRole('button', { name: `Continue as ${creds('viewer').user}` });
  await expect(again).toBeVisible();
  await page.unroute(me);
  await again.click();
  await expect(user(page)).toHaveText(creds('viewer').user);
  await expect(page).toHaveURL(/#\/sessions\?stream=cam1$/);
});

/**
 * Two servers: the harness starts one, and the console knows a server by
 * its address, so 127.0.0.1 and localhost are two to it, each with its own
 * entry and session.
 */
test('two servers: each keeps its own session, and Switch server goes back without a password', async ({ page }) => {
  test.skip(mode() !== 'standalone', 'an embedded console is not in server.api.cors.origins');
  const other = `localhost:${new URL(serverUrl()).port}`;
  const editor = creds('editor');
  const viewer = creds('viewer');
  const server = page.locator('.slate-name');
  await signIn(page, 'editor');
  await menu(page, 'Switch server');
  // The one just left is offered again; another address asks for its own user.
  await expect(page.getByRole('button', { name: `Continue as ${editor.user}` })).toBeVisible();
  await expect(async () => {
    if (await user(page).isVisible()) return;
    await fillSignIn(page, viewer, { address: other });
    await expect(user(page)).toBeVisible();
  }).toPass({ timeout: 60_000 });
  await expect(server).toHaveText(other);
  await expect(user(page)).toHaveText(viewer.user);

  // Another tab goes back to the first server; each tab then reloads on its own.
  const second = await page.context().newPage();
  await second.goto(consoleUrl());
  await expect(second.locator('.slate-name')).toHaveText(other);
  await menu(second, 'Switch server');
  await second.getByLabel('Server', { exact: true }).selectOption({ label: serverAddress() });
  await second.getByRole('button', { name: `Continue as ${editor.user}` }).click();
  await expect(second.locator('.slate-name')).toHaveText(serverAddress());
  await page.reload();
  await expect(server).toHaveText(other);
  await second.reload();
  await expect(second.locator('.slate-name')).toHaveText(serverAddress());

  // Signing out of one leaves the other.
  await menu(second, 'Sign out');
  await expect(heading(second)).toBeVisible();
  await expect(user(page)).toHaveText(viewer.user);
  expect(await isKept(page)).toBe(false);
  expect(await isKept(page, `http://${other}`)).toBe(true);
});
