import { QueryClient } from '@tanstack/react-query';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { signOut } from '../../api/session';
import { StreamDetail } from '../../pages/StreamDetail';
import { json, mockFetch } from '../../test/http';
import { renderUi, signInAs } from '../../test/render';
import { fakeServer, RAW, RESOLVED } from '../../test/streamServer';
import {
  type Applied,
  deleteStream,
  errorsByField,
  fieldOf,
  kickPublisher,
  makePermanent,
  OUTCOME_TEXT,
  outcomeText,
  saveStream,
  validName,
} from './actions';

afterEach(() => signOut('user'));

const err = (status: number, code: string, message: string, errors: string[] = []) =>
  json(status, { error: { code, message, errors } });

// The editor mounts the form and the JSON together: a loaded parallel run needs more than 5 s.
describe('actions', { timeout: 15_000 }, () => {
  it('save sends If-Match', async () => {
    await signInAs('editor');
    const srv = fakeServer();
    const r = await saveStream('cam1', { ...RAW, disabled: true }, '"e1"');
    expect(r.applied).toBe('outputs');
    expect(srv.puts[0]).toMatchObject({ path: '/api/v1/streams/cam1', ifMatch: '"e1"' });
    await saveStream('cam1', RAW, undefined);
    expect(srv.puts[1]?.ifMatch).toBeNull();
  });

  it('fieldOf reads the paths of the title, the tags, the live segments, the recorded renditions and a push', () => {
    expect(fieldOf('stream "cam1": title: 129 characters, want at most 128')).toBe('title');
    expect(fieldOf('stream "cam1": tags[2]: repeats tags[0]')).toBe('tags.2');
    expect(fieldOf('stream "cam1": live.segment_sec: 11, want 0 to 10')).toBe('live.segment_sec');
    expect(fieldOf('stream "cam1": live: segment_sec 10 times window_segments 60 is 600 s, want at most 300')).toBe(
      'live',
    );
    expect(fieldOf('stream "cam1": dvr.renditions[0]: "720p" is not a label of transcode.renditions')).toBe(
      'dvr.renditions.0',
    );
    expect(fieldOf('stream "cam1": outputs.push[1].name: is blank; leave it out for none')).toBe('outputs.push.1.name');
  });

  it("the toast names each of the nine applied values with R-CN13's texts", () => {
    expect(OUTCOME_TEXT).toEqual({
      created: 'Saved: applied as created',
      started: 'Enabled: the stream started',
      stopped: 'Disabled: the stream stopped',
      unchanged: 'Saved: applied as unchanged',
      metadata: 'Saved: only the title, the description or the tags changed. Nothing that runs was touched.',
      outputs: 'Saved: applied as outputs',
      live: 'Saved: applied as live',
      rebuild: 'Saved: applied as rebuild. Its viewers reconnected.',
      deleted: 'Saved: applied as deleted',
    } satisfies Record<Applied, string>);
  });

  it('outcomeText: stopped with the stream disabled before and after reads "Saved: the stream stays disabled."; stopped from an enabled stream reads "Disabled: the stream stopped"; every other value reads OUTCOME_TEXT\'s', () => {
    expect(outcomeText('stopped', { disabled: true }, { disabled: true })).toBe('Saved: the stream stays disabled.');
    expect(outcomeText('stopped', {}, { disabled: true })).toBe('Disabled: the stream stopped');
    for (const a of Object.keys(OUTCOME_TEXT) as Applied[])
      if (a !== 'stopped') expect(outcomeText(a, { disabled: true }, { disabled: true })).toBe(OUTCOME_TEXT[a]);
  });

  it('fieldOf reads inputs[0].headers["Host"] as inputs.0.headers.Host', () => {
    expect(fieldOf('stream "cam1": inputs[0].headers["Host"]: the value is empty')).toBe('inputs.0.headers.Host');
  });

  it('fieldOf reads a header name with a dot, and an Unmask refusal of a header', () => {
    expect(fieldOf('stream "a": inputs[1].headers["X.Api-Key"]: is repeated')).toBe('inputs.1.headers.X.Api-Key');
    expect(
      fieldOf(
        'streams[3] (cam): inputs[0].headers["Authorization"]: holds the redaction mask and the stored stream has no one secret it stands for; send the real value',
      ),
    ).toBe('inputs.0.headers.Authorization');
    expect(fieldOf('stream "a": inputs[0].headers: a name is not a token')).toBe('inputs.0.headers');
  });

  it('errorsByField puts inputs[1].headers["X-A"] on inputs.1.headers.X-A when listed, else on inputs.1', () => {
    const e = 'stream "a": inputs[1].headers["X-A"]: the value is empty';
    expect(Object.keys(errorsByField([e], ['inputs.1', 'inputs.1.headers.X-A']))).toEqual(['inputs.1.headers.X-A']);
    expect(Object.keys(errorsByField([e], ['inputs.1']))).toEqual(['inputs.1']);
    const dotted = 'stream "a": inputs[1].headers["X.A"]: the value is empty';
    expect(Object.keys(errorsByField([dotted], ['inputs.1', 'inputs.1.headers']))).toEqual(['inputs.1.headers']);
  });

  it('make permanent sends the resolved document without If-Match', async () => {
    await signInAs('editor');
    const srv = fakeServer({ raw: null });
    await makePermanent('cams-c1', RESOLVED);
    expect(srv.puts).toEqual([{ path: '/api/v1/streams/cams-c1', body: RESOLVED, ifMatch: null }]);
  });

  it('kick publisher deletes every publish session of the stream and reports the count', async () => {
    await signInAs('editor');
    const srv = fakeServer({ publishers: ['aa', 'bb'] });
    expect(await kickPublisher('cams-c1')).toBe(2);
    const list = srv.calls.find((c) => c.path === '/api/v1/sessions');
    expect(list).toBeDefined();
    expect(srv.calls.filter((c) => c.method === 'DELETE').map((c) => c.path)).toEqual([
      '/api/v1/sessions/aa',
      '/api/v1/sessions/bb',
    ]);
  });

  it('kick publisher refreshes the sessions and status even when a kick fails partway', async () => {
    await signInAs('editor');
    mockFetch((url, init) => {
      if (init.method === 'DELETE')
        return url.endsWith('/aa') ? new Response(null, { status: 204 }) : err(500, 'internal', 'internal error');
      return json(200, {
        sessions: [
          { id: 'aa', stream: 'c1', direction: 'publish' },
          { id: 'bb', stream: 'c1', direction: 'publish' },
        ],
        total: 2,
      });
    });
    const client = new QueryClient();
    const spy = vi.spyOn(client, 'invalidateQueries');
    await expect(kickPublisher('c1', client)).rejects.toThrow('internal error');
    const keys = spy.mock.calls.map((c) => c[0]?.queryKey?.at(-1));
    expect(keys).toEqual(expect.arrayContaining(['sessions', 'status']));
  });

  it('delete also marks the record and /resolved stale', async () => {
    await signInAs('editor');
    fakeServer();
    const client = new QueryClient();
    const spy = vi.spyOn(client, 'invalidateQueries');
    await deleteStream('cam1', '"e1"', client);
    const keys = spy.mock.calls.map((c) => c[0]?.queryKey?.slice(2));
    expect(keys).toEqual(expect.arrayContaining([['streams'], ['status'], ['stream', 'cam1'], ['resolved', 'cam1']]));
  });

  it('delete needs the name typed and sends If-Match', async () => {
    await signInAs('editor');
    const srv = fakeServer();
    const { history } = renderUi(createElement(StreamDetail, { name: 'cam1' }), { path: '/streams/cam1' });
    const u = userEvent.setup();
    await u.click(await screen.findByRole('button', { name: 'Delete' }));
    const dlg = await screen.findByRole('dialog', { name: 'Delete cam1?' });
    const go = within(dlg).getByRole('button', { name: 'Delete' });
    expect(go).toBeDisabled();
    await u.type(within(dlg).getByRole('textbox', { name: 'Type cam1 to confirm' }), 'cam1');
    await u.click(go);
    await waitFor(() => expect(srv.calls.some((c) => c.method === 'DELETE')).toBe(true));
    expect(srv.calls.find((c) => c.method === 'DELETE')).toEqual({
      method: 'DELETE',
      path: '/api/v1/streams/cam1',
      ifMatch: '"e1"',
    });
    await waitFor(() => expect(history.at(-1)).toBe('/streams'));
    expect(await screen.findByText('Deleted cam1')).toBeInTheDocument();
  });

  it('validName is spec.ValidName', () => {
    for (const ok of ['cam1', '0', 'a-b', 'com10', 'x'.repeat(63)]) expect(validName(ok)).toBe(true);
    for (const bad of ['', 'Cam', '-a', 'a_b', 'con', 'lpt3', 'nul', 'x'.repeat(64)])
      expect(validName(bad)).toBe(false);
  });
});
