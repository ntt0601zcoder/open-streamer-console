import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { type Stream, useStream } from '../../api/queries';
import { signOut } from '../../api/session';
import { json } from '../../test/http';
import { renderUi, signInAs } from '../../test/render';
import { fakeServer } from '../../test/streamServer';
import { StateAction } from './StateAction';

afterEach(() => signOut('user'));

/** An active read of cam1's record, so a refresh shows as a new GET. */
function Reader() {
  useStream('cam1');
  return null;
}

const gets = (srv: { calls: { method: string; path: string }[] }) =>
  srv.calls.filter((c) => c.method === 'GET' && c.path === '/api/v1/streams/cam1').length;

const RAW: Stream = { name: 'cam1', template: 'cams', inputs: [{ url: 'rtsp://cam.example/1' }] };

describe('StateAction', () => {
  it('Disable asks, then PUTs disabled:true with If-Match and only raw\'s keys, and toasts "Disabled: the stream stopped"', async () => {
    await signInAs('editor');
    const srv = fakeServer({
      raw: RAW,
      putAnswers: [json(200, { stream: RAW, applied: 'stopped' }, { ETag: '"e2"' })],
    });
    renderUi(<StateAction name="cam1" raw={RAW} etag='"e1"' />);
    const u = userEvent.setup();
    await u.click(screen.getByRole('button', { name: 'Disable' }));
    const dlg = await screen.findByRole('dialog', { name: 'Disable cam1?' });
    expect(dlg).toHaveTextContent('It stops: its viewers and publisher are cut off. It stays in the config.');
    expect(srv.puts).toHaveLength(0);
    await u.click(within(dlg).getByRole('button', { name: 'Disable' }));
    await waitFor(() => expect(srv.puts).toHaveLength(1));
    expect(srv.puts[0]).toEqual({ path: '/api/v1/streams/cam1', body: { ...RAW, disabled: true }, ifMatch: '"e1"' });
    expect(await screen.findByText('Disabled: the stream stopped')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('Enable PUTs raw without disabled, and toasts "Enabled: the stream started"', async () => {
    await signInAs('editor');
    const off = { ...RAW, disabled: true };
    const srv = fakeServer({ raw: off, putAnswers: [json(200, { stream: RAW, applied: 'started' })] });
    renderUi(<StateAction name="cam1" raw={off} etag='"e1"' />);
    const u = userEvent.setup();
    expect(screen.queryByRole('button', { name: 'Disable' })).toBeNull();
    await u.click(screen.getByRole('button', { name: 'Enable' }));
    const dlg = await screen.findByRole('dialog', { name: 'Enable cam1?' });
    expect(dlg).toHaveTextContent(
      'It starts with the configuration shown on this page. The server checks it first (listeners, transcoder, assets) and can refuse it.',
    );
    await u.click(within(dlg).getByRole('button', { name: 'Enable' }));
    await waitFor(() => expect(srv.puts).toHaveLength(1));
    expect(srv.puts[0]?.body).toEqual(RAW);
    expect('disabled' in (srv.puts[0]?.body ?? {})).toBe(false);
    expect(await screen.findByText('Enabled: the stream started')).toBeInTheDocument();
  });

  it('a 412 keeps the dialog with the changed text and refreshes the stream', async () => {
    await signInAs('editor');
    const srv = fakeServer({
      raw: RAW,
      putAnswers: [json(412, { error: { code: 'precondition_failed', message: 'the ETag does not match' } })],
    });
    renderUi(
      <>
        <Reader />
        <StateAction name="cam1" raw={RAW} etag='"e1"' />
      </>,
    );
    await waitFor(() => expect(gets(srv)).toBe(1));
    const u = userEvent.setup();
    await u.click(screen.getByRole('button', { name: 'Disable' }));
    const dlg = await screen.findByRole('dialog', { name: 'Disable cam1?' });
    await u.click(within(dlg).getByRole('button', { name: 'Disable' }));
    expect(
      await within(dlg).findByText('This stream was changed after you opened it. Look at the change, then try again.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Disable cam1?' })).toBeInTheDocument();
    expect(srv.puts).toHaveLength(1);
    await waitFor(() => expect(gets(srv)).toBe(2));
  });

  it("a 422 on Enable keeps the dialog and shows the server's reason", async () => {
    await signInAs('editor');
    const off = { ...RAW, disabled: true };
    fakeServer({
      raw: off,
      putAnswers: [
        json(422, {
          error: {
            code: 'invalid',
            message:
              'stream "cam1": check: outputs.rtmp: the server\'s rtmp listener is off: set server.rtmp.listen or server.rtmp.tls_listen and restart, or turn the output off',
            errors: ["outputs.rtmp: the server's rtmp listener is off"],
          },
        }),
      ],
    });
    renderUi(<StateAction name="cam1" raw={off} etag='"e1"' />);
    const u = userEvent.setup();
    await u.click(screen.getByRole('button', { name: 'Enable' }));
    const dlg = await screen.findByRole('dialog', { name: 'Enable cam1?' });
    await u.click(within(dlg).getByRole('button', { name: 'Enable' }));
    const alert = await within(dlg).findByRole('alert');
    expect(alert).toHaveTextContent('stream "cam1": check: outputs.rtmp: the server\'s rtmp listener is off');
    expect(within(alert).getByText("outputs.rtmp: the server's rtmp listener is off")).toBeInTheDocument();
    // Confirm stays available to try again.
    expect(within(dlg).getByRole('button', { name: 'Enable' })).toBeEnabled();
  });

  it('a 409 config_changed keeps the dialog, shows the reason and refreshes the stream', async () => {
    await signInAs('editor');
    const srv = fakeServer({
      raw: RAW,
      putAnswers: [
        json(409, { error: { code: 'config_changed', message: 'the config file changed on disk: reload it first' } }),
      ],
    });
    renderUi(
      <>
        <Reader />
        <StateAction name="cam1" raw={RAW} etag='"e1"' />
      </>,
    );
    await waitFor(() => expect(gets(srv)).toBe(1));
    const u = userEvent.setup();
    await u.click(screen.getByRole('button', { name: 'Disable' }));
    const dlg = await screen.findByRole('dialog', { name: 'Disable cam1?' });
    await u.click(within(dlg).getByRole('button', { name: 'Disable' }));
    expect(await within(dlg).findByRole('alert')).toHaveTextContent('the config file changed on disk');
    await waitFor(() => expect(gets(srv)).toBe(2));
    await u.click(within(dlg).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(gets(srv)).toBe(2);
  });
});
