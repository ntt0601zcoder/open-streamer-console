import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import type { StatusPush } from '../../api/contract';
import type { Stream } from '../../api/queries';
import { useStream } from '../../api/queries';
import { signOut } from '../../api/session';
import { json } from '../../test/http';
import { renderUi, signInAs } from '../../test/render';
import { fakeServer } from '../../test/streamServer';
import { statsStatus } from '../../test/v201';
import { matchPushes } from './config/values';
import { PushTargets } from './PushTargets';

afterEach(() => signOut('user'));

const YT = 'rtmp://yt.example/live2/xxxxx';
const RAW: Stream = {
  name: 'cam1',
  template: 'cams',
  outputs: {
    hls: true,
    push: [
      { url: YT, name: 'YouTube' },
      { url: 'rtmp://b.example/a/ab', disabled: true },
    ],
  },
};
const live = (o: Partial<StatusPush> = {}): StatusPush => ({
  id: '1a2b3c4d',
  target: YT,
  state: 'publishing',
  connects: 1,
  failures: 0,
  ...o,
});
const pushes = [
  live({ name: 'YouTube' }),
  live({ id: '2', target: 'rtmp://b.example/a/ab', state: 'disabled', connects: 0 }),
];

const items = () => [...screen.getByRole('list', { name: 'Push destinations' }).children] as HTMLElement[];
const at = (i: number) => within(items()[i] as HTMLElement);
const sw = (name: string) => screen.getByRole('checkbox', { name });

/** An active read of cam1's record, so a refresh shows as a new GET. */
function Reader() {
  return <p>{useStream('cam1').data === undefined ? 'reading' : 'read'}</p>;
}

describe('PushTargets', () => {
  it('each target with its name, state, counts and last error, redacted; one switched off is no failure', async () => {
    await signInAs('viewer');
    const st = statsStatus('cam1', {
      pushes: [
        live({
          name: 'YouTube',
          state: 'backoff',
          connects: 2,
          failures: 3,
          last_error: 'dial rtmp://y/a?key=zz9: no',
        }),
        ...pushes.slice(1),
      ],
    });
    renderUi(<PushTargets name="cam1" raw={RAW} resolved={RAW} etag='"e1"' status={st} />);
    expect(items()).toHaveLength(2);
    expect(items()[0]).toHaveTextContent('YouTube');
    expect(items()[0]).toHaveTextContent(YT);
    expect(items()[0]).toHaveTextContent('backoff · 2 connects · 3 failures');
    expect(items()[0]).toHaveTextContent('dial rtmp://y/a?key=xxxxx no');
    expect(items()[1]).toHaveTextContent('Push 2');
    expect(items()[1]).toHaveTextContent('switched off');
    expect(items()[1]).not.toHaveTextContent(/connect|failure/);
    // A viewer has no switch.
    expect(screen.queryByRole('checkbox')).toBeNull();
  });

  it('targets shown alike are told apart by name, then by order; between runs none runs', async () => {
    await signInAs('viewer');
    const three: Stream = { name: 'cam1', outputs: { push: [{ url: YT }, { url: YT, name: 'b' }, { url: YT }] } };
    const st = statsStatus('cam1', {
      pushes: [live({ state: 'connecting' }), live({ state: 'waiting' }), live({ name: 'b', state: 'publishing' })],
    });
    const ui = (s: typeof st) => <PushTargets name="cam1" raw={three} resolved={three} etag='"e1"' status={s} />;
    const { rerender } = renderUi(ui(st));
    expect(items().map((i) => i.querySelector('.push-state')?.textContent)).toEqual([
      'connecting · 1 connect · 0 failures',
      'publishing · 1 connect · 0 failures',
      'waiting · 1 connect · 0 failures',
    ]);
    rerender(ui(statsStatus('cam1')));
    expect(items().map((i) => i.querySelector('.push-state')?.textContent)).toEqual(Array(3).fill('not running'));
  });

  it('renamed before the status caught up, a target takes the entry that is left, as the configuration card has it', async () => {
    await signInAs('viewer');
    const two: Stream = { name: 'cam1', outputs: { push: [{ url: YT, name: 'new' }, { url: YT }] } };
    const st = statsStatus('cam1', {
      pushes: [live({ state: 'connecting' }), live({ name: 'old', state: 'publishing' })],
    });
    renderUi(<PushTargets name="cam1" raw={two} resolved={two} etag='"e1"' status={st} />);
    const shown = items().map((i) => i.querySelector('.push-state')?.textContent?.split(' ')[0]);
    expect(shown).toEqual(['publishing', 'connecting']);
    const card = matchPushes(two.outputs?.push ?? [], st.pushes ?? []);
    expect(card.map((r) => r.live?.state)).toEqual(shown);
  });

  it('the record says whether one is on: switched on, with a status that still says disabled, it is not running', async () => {
    await signInAs('viewer');
    const on: Stream = { name: 'cam1', outputs: { push: [{ url: YT }] } };
    const st = statsStatus('cam1', { pushes: [live({ state: 'disabled', connects: 0 })] });
    renderUi(<PushTargets name="cam1" raw={on} resolved={on} etag='"e1"' status={st} />);
    expect(items()[0]?.querySelector('.push-state')).toHaveTextContent(/^not running$/);
    expect(items()[0]).not.toHaveAttribute('data-off');
  });

  it.each([
    [412, 'precondition_failed'],
    [409, 'config_changed'],
  ])('a refusal over a change made elsewhere (%i %s) reads the record again', async (code, name) => {
    await signInAs('editor');
    const srv = fakeServer({
      raw: RAW,
      resolved: RAW,
      putAnswers: [json(code, { error: { code: name, message: 'changed' } })],
    });
    renderUi(
      <>
        <Reader />
        <PushTargets name="cam1" raw={RAW} resolved={RAW} etag='"e1"' status={statsStatus('cam1', { pushes })} />
      </>,
    );
    await screen.findByText('read');
    const reads = () => srv.calls.filter((c) => c.method === 'GET' && c.path === '/api/v1/streams/cam1').length;
    expect(reads()).toBe(1);
    const u = userEvent.setup();
    await u.click(sw('YouTube'));
    await u.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Switch off' }));
    await waitFor(() => expect(reads()).toBe(2));
    expect(srv.puts).toHaveLength(1);
  });

  it('an editor switches one off after a question: only its disabled changes, with If-Match', async () => {
    await signInAs('editor');
    const srv = fakeServer({ raw: RAW, resolved: RAW });
    const st = statsStatus('cam1', { pushes });
    renderUi(<PushTargets name="cam1" raw={RAW} resolved={RAW} etag='"e1"' status={st} />);
    expect(sw('YouTube')).toBeChecked();
    expect(sw('Push 2')).not.toBeChecked();
    const u = userEvent.setup();
    await u.click(sw('YouTube'));
    const dlg = await screen.findByRole('dialog', { name: 'Switch off YouTube?' });
    expect(dlg).toHaveTextContent(`The server stops sending cam1 to ${YT}.`);
    expect(dlg).toHaveTextContent('No viewer and no other destination is touched.');
    // It stays as it was until the server has said yes.
    expect(sw('YouTube')).toBeChecked();
    expect(srv.puts).toHaveLength(0);
    await u.click(within(dlg).getByRole('button', { name: 'Switch off' }));
    expect(await screen.findByText('YouTube is switched off.')).toBeInTheDocument();
    expect(srv.puts).toEqual([
      {
        path: '/api/v1/streams/cam1',
        ifMatch: '"e1"',
        body: {
          ...RAW,
          outputs: { hls: true, push: [{ url: YT, name: 'YouTube', disabled: true }, RAW.outputs?.push?.[1]] },
        },
      },
    ]);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('switching one on leaves disabled out', async () => {
    await signInAs('editor');
    const srv = fakeServer({ raw: RAW, resolved: RAW });
    renderUi(<PushTargets name="cam1" raw={RAW} resolved={RAW} etag='"e1"' status={statsStatus('cam1', { pushes })} />);
    const u = userEvent.setup();
    await u.click(sw('Push 2'));
    const dlg = await screen.findByRole('dialog', { name: 'Switch on Push 2?' });
    await u.click(within(dlg).getByRole('button', { name: 'Switch on' }));
    expect(await screen.findByText('Push 2 is switched on.')).toBeInTheDocument();
    expect(srv.puts[0]?.body.outputs?.push?.[1]).toEqual({ url: 'rtmp://b.example/a/ab' });
  });

  it("the template's targets: the question says the stream then writes its own outputs, whole", async () => {
    await signInAs('editor');
    const raw: Stream = { name: 'cam1', template: 'cams' };
    const resolved: Stream = {
      name: 'cam1',
      template: 'cams',
      outputs: { hls: true, srt: true, srt_passphrase: 'xxxxx', push: [{ url: YT }] },
      dvr: { retention_hours: 1 },
    };
    const srv = fakeServer({ raw, resolved });
    renderUi(<PushTargets name="cam1" raw={raw} resolved={resolved} etag='"e1"' status={statsStatus('cam1')} />);
    const u = userEvent.setup();
    await u.click(sw('Push 1'));
    const dlg = await screen.findByRole('dialog');
    expect(dlg).toHaveTextContent('This stream will stop inheriting outputs from template cams.');
    await u.click(within(dlg).getByRole('button', { name: 'Switch off' }));
    await waitFor(() => expect(srv.puts).toHaveLength(1));
    expect(srv.puts[0]?.body).toEqual({
      ...raw,
      outputs: { hls: true, srt: true, srt_passphrase: 'xxxxx', push: [{ url: YT, disabled: true }] },
    });
  });

  it('a change made while the question is open is not overwritten: a 412 closes it, and says so', async () => {
    await signInAs('editor');
    const srv = fakeServer({
      raw: RAW,
      resolved: RAW,
      putAnswers: [json(412, { error: { code: 'precondition_failed', message: 'the ETag does not match' } })],
    });
    const st = statsStatus('cam1', { pushes });
    const { rerender } = renderUi(<PushTargets name="cam1" raw={RAW} resolved={RAW} etag='"e1"' status={st} />);
    const u = userEvent.setup();
    await u.click(sw('YouTube'));
    // Someone turned the list round; the target asked about is another entry now.
    const turned: Stream = { ...RAW, outputs: { hls: true, push: [...(RAW.outputs?.push ?? [])].reverse() } };
    rerender(<PushTargets name="cam1" raw={turned} resolved={turned} etag='"e2"' status={st} />);
    await u.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Switch off' }));
    expect(
      await screen.findByText(
        'cam1 was changed meanwhile, so nothing was switched. Look at its push destinations, then try again.',
      ),
    ).toBeInTheDocument();
    expect(srv.puts[0]).toMatchObject({ ifMatch: '"e1"', body: { outputs: { push: [{ name: 'YouTube' }, {}] } } });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it("another refusal stays in the dialog with the server's reason", async () => {
    await signInAs('editor');
    fakeServer({
      raw: RAW,
      resolved: RAW,
      putAnswers: [
        json(422, {
          error: { code: 'invalid_config', message: 'invalid', errors: ['outputs.push[0].url: holds the mask'] },
        }),
      ],
    });
    renderUi(<PushTargets name="cam1" raw={RAW} resolved={RAW} etag='"e1"' status={statsStatus('cam1', { pushes })} />);
    const u = userEvent.setup();
    await u.click(sw('YouTube'));
    const dlg = screen.getByRole('dialog');
    await u.click(within(dlg).getByRole('button', { name: 'Switch off' }));
    expect(await within(dlg).findByRole('alert')).toHaveTextContent('outputs.push[0].url: holds the mask');
    expect(at(0).getByRole('checkbox')).toBeChecked();
  });

  it('a runtime stream (no record) has no switch; a stream without targets shows nothing', async () => {
    await signInAs('editor');
    const st = statsStatus('cam1', { pushes });
    const { container, rerender } = renderUi(<PushTargets name="cam1" resolved={RAW} status={st} />);
    expect(items()).toHaveLength(2);
    expect(screen.queryByRole('checkbox')).toBeNull();
    rerender(<PushTargets name="cam1" raw={{ name: 'cam1' }} resolved={{ name: 'cam1' }} status={st} />);
    expect(container.querySelector('ul')).toBeNull();
  });
});
