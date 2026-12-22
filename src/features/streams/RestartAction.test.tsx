import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { useStatus } from '../../api/queries';
import { signOut } from '../../api/session';
import { headerOf, json, mockFetch } from '../../test/http';
import { renderUi, signInAs } from '../../test/render';
import { statsStatus } from '../../test/v201';
import { RestartAction } from './RestartAction';

afterEach(() => signOut('user'));

/** An active read of cam1's status, so a refresh shows as a new GET. */
function Reader() {
  const st = useStatus('cam1');
  return <p>generation {st.data?.generation}</p>;
}

/** Restart pressed and confirmed, with the POST answered by answer. */
async function restarted(answer: () => Response) {
  await signInAs('editor');
  const { calls } = mockFetch((_url, init) =>
    init.method === 'POST' ? answer() : json(200, statsStatus('cam1', { generation: 7 })),
  );
  renderUi(
    <>
      <Reader />
      <RestartAction name="cam1" />
    </>,
  );
  await screen.findByText('generation 7');
  const u = userEvent.setup();
  await u.click(screen.getByRole('button', { name: 'Restart' }));
  const dlg = await screen.findByRole('dialog', { name: 'Restart cam1?' });
  expect(calls.some((c) => c.init.method === 'POST')).toBe(false);
  await u.click(within(dlg).getByRole('button', { name: 'Restart' }));
  const reads = () => calls.filter((c) => c.url.endsWith('/status')).length;
  return { calls, dlg, reads };
}

const refused = (status: number, code: string, message: string) => () => json(status, { error: { code, message } });

describe('RestartAction', () => {
  it('asks, saying what viewers notice, then POSTs; the old generation in the answer says nothing', async () => {
    const { calls, dlg, reads } = await restarted(() => json(202, statsStatus('cam1', { generation: 1 })));
    expect(dlg).toHaveTextContent('Viewers lose the picture for some seconds');
    expect(dlg).toHaveTextContent('A publisher stays connected');
    expect(await screen.findByText('Restarting cam1: it runs again as soon as an input delivers.')).toBeInTheDocument();
    const post = calls.find((c) => c.init.method === 'POST');
    expect(post?.url).toMatch(/\/api\/v1\/streams\/cam1\/restart$/);
    expect(headerOf(post?.init ?? {}, 'X-Requested-By')).not.toBeNull();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    // The status is read again; the answer's own, which may be the old run's, is not shown.
    await waitFor(() => expect(reads()).toBe(2));
    expect(screen.getByText('generation 7')).toBeInTheDocument();
  });

  it.each([
    [
      'a stream that is gone',
      404,
      'not_found',
      'no such stream',
      "cam1 isn't there any more: it was deleted, or its publisher left.",
    ],
    ['a disabled one', 409, 'not_running', 'the stream is disabled', 'cam1 is disabled: enable it to run it.'],
    ['a disabled one, by its own code', 409, 'disabled', 'off', 'cam1 is disabled: enable it to run it.'],
    [
      'one that cannot run',
      409,
      'not_running',
      'the stream cannot run: the last_error of its status says why',
      "cam1 can't run as it is configured. Its last error, on this page, says why.",
    ],
    ['a server that stops', 503, 'unavailable', 'the server is stopping', 'the server is stopping'],
  ])('%s stays in the dialog, in words, and the page reads again', async (_what, status, code, message, text) => {
    const { dlg, reads } = await restarted(refused(status, code, message));
    expect(await within(dlg).findByRole('alert')).toHaveTextContent(text);
    await waitFor(() => expect(reads()).toBe(2));
    expect(within(dlg).getByRole('button', { name: 'Restart' })).toBeEnabled();
  });

  it.each([
    [409, 'config_invalid_entries', 'the config holds entries the start skipped', undefined],
    [422, 'invalid_config', 'the config is invalid', ['sessions.geoip_db: the file cannot be read']],
  ])(
    'a stream left stopped and a config that is refused (%s %s) sends to Config',
    async (status, code, message, errors) => {
      const { dlg } = await restarted(() => json(status, { error: { code, message, errors } }));
      expect(await within(dlg).findByRole('alert')).toHaveTextContent(errors?.[0] ?? message);
      expect(within(dlg).getByRole('link', { name: 'Config' })).toHaveAttribute('href', '/config');
    },
  );
});
