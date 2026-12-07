import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Stream } from '../../api/queries';
import { signOut } from '../../api/session';
import { StreamDetail } from '../../pages/StreamDetail';
import { renderUi, signInAs } from '../../test/render';
import { fakeServer, RAW, RESOLVED } from '../../test/streamServer';
import {
  canonical,
  changedKeys,
  inheritedUnits,
  planSave,
  protectionLost,
  seedUnit,
  setUnit,
  TEMPLATE_FIRST,
  unitValue,
  writtenUnits,
} from './inherit';

// CodeMirror in jsdom is slow and hard to type into: the JSON tab's editor is a plain textarea here.
vi.mock('../../ui/CodeEditor', () => ({
  CodeEditor: (p: { label: string; value: string; onChange(v: string): void }) =>
    createElement('textarea', {
      'aria-label': p.label,
      value: p.value,
      onChange: (e: { target: { value: string } }) => p.onChange(e.target.value),
    }),
}));

afterEach(() => signOut('user'));

const user = () => userEvent.setup();

async function openDetail() {
  await signInAs('editor');
  const srv = fakeServer();
  renderUi(createElement(StreamDetail, { name: 'cam1' }));
  await screen.findByRole('tab', { name: 'Edit' });
  return srv;
}

async function openJson() {
  const srv = await openDetail();
  await user().click(screen.getByRole('tab', { name: 'JSON' }));
  const box = (await screen.findByRole('textbox', { name: 'Stream document (JSON)' })) as HTMLTextAreaElement;
  return { srv, box };
}

const typeJson = (box: HTMLTextAreaElement, doc: Stream) =>
  fireEvent.change(box, { target: { value: JSON.stringify(doc, null, 2) } });

describe('inherit (pure)', () => {
  it('inheritedUnits: in resolved, absent in raw, and only with a template', () => {
    expect(inheritedUnits(RAW, RESOLVED)).toEqual(['outputs', 'thumbnail', 'dvr'].sort((a, b) => order(a) - order(b)));
    expect(inheritedUnits({ ...RAW, template: undefined } as Stream, RESOLVED)).toEqual([]);
    // An empty list is no list: inputs [] inherit.
    expect(inheritedUnits({ ...RAW, inputs: [] }, RESOLVED)).toContain('inputs');
  });

  it('the transcode block is three units', () => {
    const raw: Stream = { name: 'a', template: 't', transcode: { audio: { copy: true } } };
    const res: Stream = { ...raw, transcode: { audio: { copy: true }, renditions: [], watermark: {} } };
    expect(inheritedUnits(raw, res)).toEqual(['transcode.renditions', 'transcode.watermark']);
    const seeded = seedUnit(raw, res, 'transcode.renditions');
    expect(seeded.transcode).toEqual({ audio: { copy: true }, renditions: [] });
    expect(setUnit(seeded, 'transcode.audio', undefined).transcode).toEqual({ renditions: [] });
    expect(setUnit({ name: 'a', transcode: { audio: { copy: true } } }, 'transcode.audio', undefined)).toEqual({
      name: 'a',
    });
  });

  it('editing an inherited outputs unit seeds it from resolved: play_auth stays true and srt_passphrase is sent as xxxxx', () => {
    const seeded = seedUnit(RAW, RESOLVED, 'outputs');
    expect(seeded.outputs).toEqual({ hls: true, srt: true, play_auth: true, srt_passphrase: 'xxxxx' });
    // A copy: changing the draft leaves resolved alone.
    expect(unitValue(seeded, 'outputs')).not.toBe(RESOLVED.outputs);
  });

  it('the same for dvr and thumbnail', () => {
    expect(seedUnit(RAW, RESOLVED, 'dvr').dvr).toEqual({ retention_hours: 24 });
    expect(seedUnit(RAW, RESOLVED, 'thumbnail').thumbnail).toEqual({ interval_sec: 10 });
  });

  it('writtenUnits lists exactly the units newly written', () => {
    const inh = inheritedUnits(RAW, RESOLVED);
    const after: Stream = { ...RAW, outputs: { hls: true }, dvr: {}, audio_language: 'en' };
    expect(writtenUnits(RAW, after, inh)).toEqual(['dvr', 'outputs']);
    expect(writtenUnits(RAW, RAW, inh)).toEqual([]);
    // A unit raw already wrote is not new.
    expect(writtenUnits(after, { ...after, dvr: { retention_hours: 2 } }, inh)).toEqual([]);
  });

  it('planSave: refusal, template confirm, unit confirm, plain save', () => {
    expect(planSave(RAW, RESOLVED, { ...RAW, template: 'prot', outputs: {} })).toEqual({
      kind: 'refuse',
      message: TEMPLATE_FIRST,
    });
    const t = planSave(RAW, RESOLVED, { ...RAW, template: 'prot' });
    expect(t.kind).toBe('template');
    expect(t.kind === 'template' && t.lines).toEqual([
      'This stream inherits thumbnail, dvr, outputs from cams. After the change they come from prot.',
      'This stream may no longer require a play token, and its SRT passphrase may go.',
    ]);
    expect(planSave(RAW, RESOLVED, { ...RAW, disabled: true })).toEqual({
      kind: 'save',
      doc: { ...RAW, disabled: true },
    });
    const u = planSave(RAW, RESOLVED, { ...RAW, dvr: {} });
    expect(u).toMatchObject({ kind: 'inherit', units: ['dvr'], template: 'cams' });
  });

  it('protectionLost and changedKeys', () => {
    // Every loss is named: both the play token and the passphrase.
    expect(protectionLost(RESOLVED, { ...RAW, outputs: { hls: true } })).toEqual([
      'This stream may no longer require a play token.',
      'Its SRT passphrase will go.',
    ]);
    expect(protectionLost(RESOLVED, { ...RAW, outputs: { play_auth: true } })).toEqual(['Its SRT passphrase will go.']);
    expect(protectionLost(RESOLVED, seedUnit(RAW, RESOLVED, 'outputs'))).toEqual([]);
    expect(changedKeys(RAW, { ...RAW, dvr: {}, inputs: [] })).toEqual(['dvr', 'inputs']);
    expect(canonical({ b: 1, a: { d: 1, c: 2 } })).toBe(canonical({ a: { c: 2, d: 1 }, b: 1 }));
  });
});

describe('inherit (the editor)', () => {
  it('an untouched inherited unit stays absent in the PUT body', async () => {
    const srv = await openDetail();
    const u = user();
    await u.click(screen.getByRole('tab', { name: 'Edit' }));
    await u.click(screen.getByRole('checkbox', { name: /^Disabled/ }));
    await u.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(srv.puts).toHaveLength(1));
    expect(srv.puts[0]?.body).toEqual({ ...RAW, disabled: true });
    expect(Object.keys(srv.puts[0]?.body ?? {})).not.toContain('outputs');
  });

  it('turning DASH on under a protected template keeps play_auth and the passphrase', async () => {
    const srv = await openDetail();
    const u = user();
    await u.click(screen.getByRole('tab', { name: 'Edit' }));
    await u.click(screen.getByRole('checkbox', { name: 'DASH' }));
    await u.click(screen.getByRole('button', { name: 'Save' }));
    const dlg = await screen.findByRole('dialog', { name: 'Stop inheriting outputs?' });
    await u.click(within(dlg).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(srv.puts).toHaveLength(1));
    expect(srv.puts[0]?.body.outputs).toEqual({
      hls: true,
      dash: true,
      srt: true,
      play_auth: true,
      srt_passphrase: 'xxxxx',
    });
  });

  it('the JSON tab: adding outputs to a stream that inherits it opens the same confirm, and Keep inheriting drops it', async () => {
    const { srv, box } = await openJson();
    typeJson(box, { ...RAW, disabled: true, outputs: { hls: true } });
    const u = user();
    await u.click(screen.getByRole('button', { name: 'Save' }));
    const dlg = await screen.findByRole('dialog', { name: 'Stop inheriting outputs?' });
    expect(dlg).toHaveTextContent('This stream will stop inheriting outputs from template cams.');
    // The JSON side wrote outputs without play_auth or the passphrase: the confirm names both.
    expect(dlg).toHaveTextContent('This stream may no longer require a play token.');
    expect(dlg).toHaveTextContent('Its SRT passphrase will go.');
    await u.click(within(dlg).getByRole('button', { name: 'Keep inheriting outputs' }));
    await waitFor(() => expect(srv.puts).toHaveLength(1));
    expect(srv.puts[0]?.body).toEqual({ ...RAW, disabled: true });
  });

  it('changing template together with an inherited unit is refused with the message, from the form and from the JSON tab', async () => {
    const srv = await openDetail();
    const u = user();
    await u.click(screen.getByRole('tab', { name: 'Edit' }));
    const tpl = screen.getByRole('textbox', { name: 'Template' });
    await u.clear(tpl);
    await u.type(tpl, 'prot');
    await u.click(screen.getByRole('checkbox', { name: 'DASH' }));
    await u.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(TEMPLATE_FIRST);

    await u.click(screen.getByRole('tab', { name: 'JSON' }));
    const box = (await screen.findByRole('textbox', { name: 'Stream document (JSON)' })) as HTMLTextAreaElement;
    typeJson(box, { ...RAW, template: 'prot', dvr: {} });
    await u.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(TEMPLATE_FIRST);
    expect(srv.puts).toHaveLength(0);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('a template change alone lists the inherited units and asks to confirm', async () => {
    const { srv, box } = await openJson();
    typeJson(box, { ...RAW, template: 'prot' });
    const u = user();
    await u.click(screen.getByRole('button', { name: 'Save' }));
    const dlg = await screen.findByRole('dialog', { name: 'Change the template?' });
    expect(dlg).toHaveTextContent(
      'This stream inherits thumbnail, dvr, outputs from cams. After the change they come from prot.',
    );
    await u.click(within(dlg).getByRole('button', { name: 'Change template' }));
    await waitFor(() => expect(srv.puts).toHaveLength(1));
    expect(srv.puts[0]?.body).toEqual({ ...RAW, template: 'prot' });
    expect(srv.puts[0]?.ifMatch).toBe('"e1"');
  });

  it('a template change on a stream that inherits no unit saves with no confirm', async () => {
    await signInAs('editor');
    const own: Stream = { ...RESOLVED };
    const srv = fakeServer({ raw: own, resolved: own });
    renderUi(createElement(StreamDetail, { name: 'cam1' }));
    const u = user();
    await u.click(await screen.findByRole('tab', { name: 'JSON' }));
    const box = (await screen.findByRole('textbox', { name: 'Stream document (JSON)' })) as HTMLTextAreaElement;
    typeJson(box, { ...own, template: 'prot' });
    await u.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(srv.puts).toHaveLength(1));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('removing the template from a protected stream warns that play_auth goes', async () => {
    await signInAs('editor');
    const srv = fakeServer({
      resolved: { ...RESOLVED, outputs: { hls: true, play_auth: true } },
    });
    renderUi(createElement(StreamDetail, { name: 'cam1' }));
    const u = user();
    await u.click(await screen.findByRole('tab', { name: 'Edit' }));
    await u.clear(screen.getByRole('textbox', { name: 'Template' }));
    await u.click(screen.getByRole('button', { name: 'Save' }));
    const dlg = await screen.findByRole('dialog', { name: 'Change the template?' });
    expect(dlg).toHaveTextContent('After the change they are off.');
    expect(dlg).toHaveTextContent('This stream may no longer require a play token.');
    expect(dlg).not.toHaveTextContent('passphrase');
    await u.click(within(dlg).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(srv.puts).toHaveLength(0);
  });
});

const ORDER = [
  'inputs',
  'layout',
  'audio_language',
  'transcode.renditions',
  'transcode.audio',
  'transcode.watermark',
  'thumbnail',
  'dvr',
  'outputs',
];
function order(u: string): number {
  return ORDER.indexOf(u);
}
