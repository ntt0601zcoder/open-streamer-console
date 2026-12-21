import { expect, go, mediaOrigin, streams, test } from './fixtures';

/**
 * Sessions (R-CN13). The viewer is the media fixture, a request context
 * with no browser (so no second context): a playlist GET opens an HLS
 * session from 127.0.0.1. A kick holds that stream, output and address for
 * 60 s, which is why the kick stream is this spec's alone.
 */
test('a player of the kick stream is listed, and Kick removes it', async ({ page, otherEditor, media }) => {
  const name = streams.kick();
  const playlist = `${await mediaOrigin(otherEditor)}/live/${name}/hls/index.m3u8`;
  expect((await media.get(playlist)).status()).toBe(200);

  await go(page, `/sessions?stream=${name}`);
  await expect(page.getByRole('heading', { level: 1, name: 'Sessions' })).toBeVisible();
  const kick = page.getByRole('button', { name: `Kick 127.0.0.1 from ${name}` });
  await expect(kick).toBeVisible({ timeout: 15_000 });
  await kick.click();
  const dialog = page.getByRole('dialog', { name: 'Kick session' });
  await dialog.getByRole('button', { name: 'End session' }).click();
  await expect(page.getByText('Session ended. Its address is refused for 60 s.')).toBeVisible();
  await expect(kick).toHaveCount(0);
  await expect(page.getByText('No session matches this filter.')).toBeVisible();
  // The hold: the same viewer is refused.
  expect((await media.get(playlist)).status()).toBe(403);
});

/** The other kind, Server token, is policies.spec's: a session of the console's own preview. */
test('a policy token session shows Policy token', () => {
  test.skip(true, 'the console mints no policy token: signing one needs the openstreamer sign-token command');
});
