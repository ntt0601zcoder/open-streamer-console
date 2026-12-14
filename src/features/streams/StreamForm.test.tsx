import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import type { Stream } from '../../api/queries';
import { signOut } from '../../api/session';
import { StreamEdit } from '../../pages/StreamEdit';
import { json } from '../../test/http';
import { renderUi, signInAs } from '../../test/render';
import { fakeServer, RAW } from '../../test/streamServer';
import { errorsByField, fieldOf } from './actions';
import { formFields, REBUILD_HINT, StreamForm } from './StreamForm';

afterEach(() => signOut('user'));

async function editTab(o: Parameters<typeof fakeServer>[0] = {}) {
  await signInAs('editor');
  const srv = fakeServer(o);
  renderUi(<StreamEdit name="cam1" />, { path: '/streams/cam1/edit' });
  await screen.findByRole('checkbox', { name: /^Disabled/ });
  return srv;
}

function Harness({
  initial,
  raw,
  resolved,
  isNew = false,
}: {
  initial: Stream;
  raw?: Stream;
  resolved?: Stream;
  isNew?: boolean;
}) {
  const [d, setD] = useState(initial);
  return (
    <>
      <StreamForm
        draft={d}
        onChange={setD}
        isNew={isNew}
        {...(raw ? { raw } : {})}
        {...(resolved ? { resolved } : {})}
      />
      <output data-testid="doc">{JSON.stringify(d)}</output>
    </>
  );
}
const docOf = () => JSON.parse(screen.getByTestId('doc').textContent ?? '{}') as Stream;

// The editor mounts the form and the JSON together: a loaded parallel run needs more than 5 s.
describe('StreamForm', { timeout: 15_000 }, () => {
  it('before saving a newly written inherited unit, "This stream will stop inheriting outputs from template cams." with Keep inheriting outputs, which drops that unit from the body', async () => {
    const srv = await editTab();
    const u = userEvent.setup();
    // The form shows the inherited values, marked.
    expect(screen.getByRole('checkbox', { name: 'HLS' })).toBeChecked();
    expect(screen.getByRole('group', { name: /Outputs/ })).toHaveTextContent('inherited from cams');
    await u.click(screen.getByRole('checkbox', { name: 'DASH' }));
    expect(screen.getByRole('group', { name: /Outputs/ })).toHaveTextContent('stops inheriting from cams when saved');
    await u.click(screen.getByRole('checkbox', { name: /^Disabled/ }));
    await u.click(screen.getByRole('button', { name: 'Save' }));
    const dlg = await screen.findByRole('dialog', { name: 'Stop inheriting outputs?' });
    expect(dlg).toHaveTextContent('This stream will stop inheriting outputs from template cams.');
    // Seeded whole: the protection is still there, so no warning.
    expect(dlg).not.toHaveTextContent('play token');
    await u.click(within(dlg).getByRole('button', { name: 'Keep inheriting outputs' }));
    await waitFor(() => expect(srv.puts).toHaveLength(1));
    expect(srv.puts[0]?.body).toEqual({ ...RAW, disabled: true });
  });

  it('two inherited units are confirmed one after the other', async () => {
    const srv = await editTab();
    const u = userEvent.setup();
    await u.click(screen.getByRole('checkbox', { name: 'DASH' }));
    const hours = screen.getByRole('spinbutton', { name: 'Keep for (hours)' });
    await u.clear(hours);
    await u.type(hours, '2');
    await u.click(screen.getByRole('button', { name: 'Save' }));
    await u.click(
      within(await screen.findByRole('dialog', { name: 'Stop inheriting dvr?' })).getByRole('button', { name: 'Save' }),
    );
    await u.click(
      within(await screen.findByRole('dialog', { name: 'Stop inheriting outputs?' })).getByRole('button', {
        name: 'Keep inheriting outputs',
      }),
    );
    await waitFor(() => expect(srv.puts).toHaveLength(1));
    expect(srv.puts[0]?.body).toEqual({ ...RAW, dvr: { retention_hours: 2 } });
  });

  it('formKeepsUnformedFields', async () => {
    const raw: Stream = {
      name: 'cam1',
      layout: ['video'],
      transcode: { renditions: [{ label: '720', height: 720, bitrate_kbps: 2500 }], watermark: { text: 'LIVE' } },
      inputs: [{ url: 'http://src.example/a.ts', program: 2, pids: [256], headers: { 'X-Key': 'xxxxx' } }],
      outputs: { hls: true, push: [{ url: 'rtmp://push.example/live/abxxxxx' }] },
    };
    const srv = await editTab({ raw, resolved: raw });
    const u = userEvent.setup();
    expect(screen.getByText(/push target: kept as stored/)).toBeInTheDocument();
    expect(screen.getByText('X-Key')).toBeInTheDocument();
    await u.click(screen.getByRole('checkbox', { name: 'DASH' }));
    await u.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(srv.puts).toHaveLength(1));
    expect(srv.puts[0]?.body).toEqual({ ...raw, outputs: { ...raw.outputs, dash: true } });
  });

  it('masks round-trip unchanged', async () => {
    const raw: Stream = {
      name: 'cam1',
      inputs: [{ url: 'rtmp://src.example/live/abxxxxx' }],
      outputs: { srt: true, srt_passphrase: 'xxxxx' },
    };
    const srv = await editTab({ raw, resolved: raw });
    const u = userEvent.setup();
    const pass = screen.getByLabelText('SRT passphrase') as HTMLInputElement;
    expect(pass.value).toBe('xxxxx');
    // Replace, then Keep: back to the mask.
    await u.click(screen.getByRole('button', { name: 'Replace' }));
    await u.click(screen.getByRole('button', { name: 'Keep' }));
    await u.click(screen.getByRole('checkbox', { name: 'HLS' }));
    await u.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(srv.puts).toHaveLength(1));
    expect(srv.puts[0]?.body).toEqual({ ...raw, outputs: { hls: true, srt: true, srt_passphrase: 'xxxxx' } });
  });

  it('rebuild hints', async () => {
    await editTab();
    const interval = screen.getByRole('spinbutton', { name: 'Seconds between shots' });
    expect(interval).toHaveAccessibleDescription(expect.stringContaining(REBUILD_HINT));
    // Outputs, inputs and DVR apply in place: no rebuild hint.
    expect(screen.getByRole('spinbutton', { name: 'Keep for (hours)' })).not.toHaveAccessibleDescription(
      expect.stringContaining(REBUILD_HINT),
    );
    // The JSON beside the form says it too.
    expect(within(screen.getByRole('region', { name: 'JSON' })).getByText(REBUILD_HINT)).toBeInTheDocument();
  });

  it('422 errors mark their fields', async () => {
    const srv = await editTab();
    srv.putAnswers.push(
      json(422, {
        error: {
          code: 'invalid_config',
          message: 'the config is invalid',
          errors: [
            'spec: validate: inputs[0].url: the scheme is not an input scheme',
            'streams[0] (cam1): line 3: dvr.retention_hours: at most 8760',
            'spec: validate: something else entirely',
          ],
        },
      }),
    );
    const u = userEvent.setup();
    const hours = screen.getByRole('spinbutton', { name: 'Keep for (hours)' });
    await u.clear(hours);
    await u.type(hours, '9000');
    await u.click(screen.getByRole('button', { name: 'Save' }));
    await u.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Save' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('something else entirely');
    expect(screen.getByRole('textbox', { name: 'Input 1 URL' })).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('textbox', { name: 'Input 1 URL' })).toHaveAccessibleDescription(/not an input scheme/);
    expect(screen.getByRole('spinbutton', { name: 'Keep for (hours)' })).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('checkbox', { name: 'HLS' })).not.toHaveAttribute('aria-invalid');
  });

  it('fieldOf and errorsByField find the nearest field', () => {
    expect(fieldOf('spec: validate: outputs.push[0].url: holds the mask')).toBe('outputs.push.0.url');
    expect(fieldOf('streams[0] (a): line 7: inputs: 0 inputs, want 1 to 8')).toBe('inputs');
    expect(fieldOf('no field here')).toBeNull();
    const fields = formFields({ name: 'a' });
    expect(
      errorsByField(['spec: validate: outputs.push[0].url: x', 'template: no template named "z"'], fields),
    ).toEqual({
      outputs: 'spec: validate: outputs.push[0].url: x',
      template: 'template: no template named "z"',
    });
  });

  it('inputs: add, edit and remove rows; an inherited list is seeded first', async () => {
    const u = userEvent.setup();
    render(
      <Harness
        initial={{ name: 'a', template: 't' }}
        raw={{ name: 'a', template: 't' }}
        resolved={{ name: 'a', template: 't', inputs: [{ url: 'srt://x' }] }}
      />,
    );
    expect(screen.getByRole('group', { name: /Inputs/ })).toHaveTextContent('inherited from t');
    await u.click(screen.getByRole('button', { name: 'Add input' }));
    expect(docOf().inputs).toEqual([{ url: 'srt://x' }, { url: '' }]);
    await u.type(screen.getByRole('textbox', { name: 'Input 2 URL' }), 'udp://y');
    const t = screen.getAllByRole('spinbutton', { name: 'Start limit (s)' })[1] as HTMLElement;
    await u.type(t, '5');
    expect(docOf().inputs?.[1]).toEqual({ url: 'udp://y', timeout_sec: 5 });
    await u.click(screen.getByRole('button', { name: 'Remove input 1' }));
    expect(docOf().inputs).toEqual([{ url: 'udp://y', timeout_sec: 5 }]);
  });

  it('a new stream: name field, empty units left out, audio language and size cap written when set', async () => {
    const u = userEvent.setup();
    render(<Harness initial={{ name: '' }} isNew />);
    await u.type(screen.getByRole('textbox', { name: 'Name' }), 'cam9');
    await u.type(screen.getByRole('textbox', { name: 'Language tag' }), 'vi');
    await u.type(screen.getByRole('spinbutton', { name: 'Size cap (MB)' }), '500');
    await u.click(screen.getByRole('checkbox', { name: 'Require a play token on every output' }));
    await u.type(screen.getByRole('textbox', { name: 'Template' }), 'cams');
    expect(docOf()).toEqual({
      name: 'cam9',
      audio_language: 'vi',
      dvr: { max_size_mb: 500 },
      outputs: { play_auth: true },
      template: 'cams',
    });
    await u.clear(screen.getByRole('textbox', { name: 'Template' }));
    expect(docOf().template).toBeUndefined();
    expect(screen.queryByText('Edited in the JSON below:')).toBeNull();
  });
});
