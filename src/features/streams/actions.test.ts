import { QueryClient } from '@tanstack/react-query';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { signOut } from '../../api/session';
import { StreamDetail } from '../../pages/StreamDetail';
import { StreamEdit } from '../../pages/StreamEdit';
import { json, mockFetch } from '../../test/http';
import { renderUi, signInAs } from '../../test/render';
import { fakeServer, RAW, RESOLVED } from '../../test/streamServer';
import {
  type Applied,
  deleteStream,
  kickPublisher,
  makePermanent,
  OUTCOME_TEXT,
  saveStream,
  validName,
} from './actions';

// The merge view's CodeMirror is replaced by two plain boxes.
vi.mock('../../ui/DiffView', () => ({
  DiffView: (p: { a: string; b: string; aLabel: string; bLabel: string; onChange?(b: string): void }) =>
    createElement(
      'div',
      null,
      createElement('textarea', { 'aria-label': p.aLabel, readOnly: true, value: p.a }),
      createElement('textarea', {
        'aria-label': p.bLabel,
        value: p.b,
        readOnly: p.onChange === undefined,
        onChange: (e: { target: { value: string } }) => p.onChange?.(e.target.value),
      }),
    ),
}));

afterEach(() => signOut('user'));

const err = (status: number, code: string, message: string, errors: string[] = []) =>
  json(status, { error: { code, message, errors } });

async function editor(o: Parameters<typeof fakeServer>[0] = {}) {
  await signInAs('editor');
  const srv = fakeServer(o);
  const r = renderUi(createElement(StreamEdit, { name: 'cam1' }), { path: '/streams/cam1/edit' });
  await screen.findByRole('checkbox', { name: /^Disabled/ });
  return { srv, ...r };
}

async function disableAndSave() {
  const u = userEvent.setup();
  await u.click(screen.getByRole('checkbox', { name: /^Disabled/ }));
  await u.click(screen.getByRole('button', { name: 'Save' }));
  return u;
}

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

  it('412 opens the merge view (stored vs mine); Overwrite resends with the fresh ETag; Discard reloads', async () => {
    const { srv } = await editor();
    srv.putAnswers.push(err(412, 'precondition_failed', 'the If-Match header does not match'));
    // Someone else saved meanwhile.
    srv.raw = { ...RAW, audio_language: 'en' };
    srv.etag = '"e9"';
    const u = await disableAndSave();
    const dlg = await screen.findByRole('dialog', { name: 'Changed since you opened it' });
    expect((within(dlg).getByLabelText('Stored') as HTMLTextAreaElement).value).toContain('"audio_language": "en"');
    expect((within(dlg).getByLabelText('Yours') as HTMLTextAreaElement).value).toContain('"disabled": true');
    // Yours is read-only: a merge is made in the form or the JSON tab, where every check runs.
    expect(within(dlg).getByLabelText('Yours')).toHaveAttribute('readonly');
    await u.click(within(dlg).getByRole('button', { name: 'Overwrite with mine' }));
    await waitFor(() => expect(srv.puts).toHaveLength(2));
    expect(srv.puts[0]?.ifMatch).toBe('"e1"');
    expect(srv.puts[1]).toMatchObject({ ifMatch: '"e9"', body: { ...RAW, disabled: true } });
    expect(await screen.findByText('Saved: applied as outputs')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('412: Discard mine drops the edit and reads the stored document again', async () => {
    const { srv } = await editor();
    srv.putAnswers.push(err(412, 'precondition_failed', 'no match'));
    const u = await disableAndSave();
    const dlg = await screen.findByRole('dialog', { name: 'Changed since you opened it' });
    srv.raw = { ...RAW, audio_language: 'en' };
    srv.etag = '"e9"';
    const gets = srv.calls.filter((c) => c.method === 'GET' && c.path === '/api/v1/streams/cam1').length;
    await u.click(within(dlg).getByRole('button', { name: 'Discard mine' }));
    await waitFor(() =>
      expect(srv.calls.filter((c) => c.method === 'GET' && c.path === '/api/v1/streams/cam1').length).toBeGreaterThan(
        gets,
      ),
    );
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Language tag' })).toHaveValue('en'));
    expect(screen.getByRole('checkbox', { name: /^Disabled/ })).not.toBeChecked();
    expect(srv.puts).toHaveLength(1);
  });

  it('412, then an outputs edit, then Overwrite: the stop-inheriting confirm comes again and play_auth survives', async () => {
    const { srv } = await editor();
    srv.putAnswers.push(err(412, 'precondition_failed', 'no match'));
    // Someone else saved meanwhile; the stream still inherits outputs from cams.
    srv.raw = { ...RAW, audio_language: 'en' };
    srv.etag = '"e9"';
    const u = userEvent.setup();
    await u.click(screen.getByRole('checkbox', { name: 'DASH' }));
    await u.click(screen.getByRole('button', { name: 'Save' }));
    await u.click(
      within(await screen.findByRole('dialog', { name: 'Stop inheriting outputs?' })).getByRole('button', {
        name: 'Save',
      }),
    );
    const merge = await screen.findByRole('dialog', { name: 'Changed since you opened it' });
    await u.click(within(merge).getByRole('button', { name: 'Overwrite with mine' }));
    // Judged again against the fresh record and a fresh /resolved.
    const again = await screen.findByRole('dialog', { name: 'Stop inheriting outputs?' });
    expect(srv.calls.filter((c) => c.path === '/api/v1/streams/cam1/resolved').length).toBeGreaterThan(1);
    expect(srv.puts).toHaveLength(1);
    await u.click(within(again).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(srv.puts).toHaveLength(2));
    expect(srv.puts[1]?.ifMatch).toBe('"e9"');
    expect(srv.puts[1]?.body.outputs).toMatchObject({ dash: true, play_auth: true, srt_passphrase: 'xxxxx' });
  });

  it('412, then Overwrite when the stored record changed its template: refused like a first save', async () => {
    const { srv } = await editor();
    srv.putAnswers.push(err(412, 'precondition_failed', 'no match'));
    srv.raw = { ...RAW, template: 'prot' };
    srv.etag = '"e9"';
    const u = userEvent.setup();
    await u.click(screen.getByRole('checkbox', { name: 'DASH' }));
    await u.click(screen.getByRole('button', { name: 'Save' }));
    await u.click(
      within(await screen.findByRole('dialog', { name: 'Stop inheriting outputs?' })).getByRole('button', {
        name: 'Save',
      }),
    );
    const merge = await screen.findByRole('dialog', { name: 'Changed since you opened it' });
    await u.click(within(merge).getByRole('button', { name: 'Overwrite with mine' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Change the template on its own first: save it, then edit the units it gives.',
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(srv.puts).toHaveLength(1);
  });

  it('409 config_changed offers Reload from disk after a confirm', async () => {
    const { srv } = await editor();
    srv.putAnswers.push(err(409, 'config_changed', 'the config file changed on disk; reload first'));
    const u = await disableAndSave();
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('The config file changed on disk');
    await u.click(within(alert).getByRole('button', { name: 'Reload from disk' }));
    const dlg = await screen.findByRole('dialog', { name: 'Reload the config from disk?' });
    expect(dlg).toHaveTextContent('Your unsaved edits to disabled are lost.');
    expect(srv.calls.some((c) => c.path === '/api/v1/reload')).toBe(false);
    await u.click(within(dlg).getByRole('button', { name: 'Reload from disk' }));
    await waitFor(() => expect(srv.calls.some((c) => c.method === 'POST' && c.path === '/api/v1/reload')).toBe(true));
    expect(await screen.findByText('Reloaded the config from disk')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('checkbox', { name: /^Disabled/ })).not.toBeChecked());
  });

  it("the toast names each of the eight applied values with R-CN13's texts", async () => {
    expect(OUTCOME_TEXT).toEqual({
      created: 'Saved: applied as created',
      started: 'Enabled: the stream started',
      stopped: 'Disabled: the stream stopped',
      unchanged: 'Saved: applied as unchanged',
      outputs: 'Saved: applied as outputs',
      live: 'Saved: applied as live',
      rebuild: 'Saved: applied as rebuild. Its viewers reconnected.',
      deleted: 'Saved: applied as deleted',
    } satisfies Record<Applied, string>);
    const { srv } = await editor();
    srv.putAnswers.push(json(200, { stream: { ...RAW, disabled: true }, applied: 'stopped' }));
    await disableAndSave();
    expect(await screen.findByText('Disabled: the stream stopped')).toBeInTheDocument();
  });

  it('saving after a template edit refreshes /resolved and the inherited marks', async () => {
    const { srv } = await editor();
    const u = userEvent.setup();
    const tpl = screen.getByRole('textbox', { name: 'Template' });
    await u.clear(tpl);
    await u.type(tpl, 'prot');
    await u.click(screen.getByRole('button', { name: 'Save' }));
    const count = (p: string) => srv.calls.filter((c) => c.method === 'GET' && c.path === p).length;
    const before = { raw: count('/api/v1/streams/cam1'), res: count('/api/v1/streams/cam1/resolved') };
    // prot gives only a DVR.
    srv.resolved = { name: 'cam1', template: 'prot', inputs: RAW.inputs, outputs: {}, dvr: { retention_hours: 1 } };
    await u.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Change template' }));
    await waitFor(() => expect(count('/api/v1/streams/cam1/resolved')).toBeGreaterThan(before.res));
    expect(count('/api/v1/streams/cam1')).toBeGreaterThan(before.raw);
    // The form's marks follow the new /resolved.
    await waitFor(() =>
      expect(screen.getByRole('group', { name: /Recording \(DVR\)/ })).toHaveTextContent('inherited from prot'),
    );
    expect(screen.getByRole('group', { name: /Thumbnail/ })).toHaveTextContent('not set');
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
