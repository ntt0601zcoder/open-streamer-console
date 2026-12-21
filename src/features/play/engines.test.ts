import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { engines, resetEngines } from '../../test/players';
import { type Fail, startDash, startHls, startHttpTs } from './engines';

vi.mock('hls.js', async () => (await import('../../test/players')).hlsModule);
vi.mock('hls.js/dist/hls.worker.js?url', () => ({ default: '/assets/hls.worker.js' }));
vi.mock('dashjs', async () => (await import('../../test/players')).dashModule);
vi.mock('mpegts.js', async () => (await import('../../test/players')).mpegtsModule);

const U = 'http://h:8080/live/cam1';

/** Starts an engine on a video of its own; returns what it told fail. */
async function started(start: typeof startHls) {
  const fail = vi.fn<Fail>();
  await start(document.createElement('video'), U, fail, new AbortController().signal);
  return fail;
}

describe.each([
  ['hls.js', startHls],
  ['dash.js', startDash],
  ['mpegts.js', startHttpTs],
] as const)('%s: what it tells fail', (_name, start) => {
  beforeEach(resetEngines);
  afterEach(() => vi.restoreAllMocks());

  it('a 403 calls fail with status 403 and no retry', async () => {
    const fail = await started(start);
    engines[0]?.refuse(403);
    expect(fail.mock.calls).toEqual([['The media server refused this stream (HTTP 403).', false, 403]]);
    expect(engines[0]?.destroyed).toBe(true);
  });

  it('a 401 calls fail with status 401', async () => {
    const fail = await started(start);
    engines[0]?.refuse(401);
    expect(fail.mock.calls).toEqual([["The stream couldn't be loaded (HTTP 401).", false, 401]]);
  });

  it('a network failure calls fail with no status', async () => {
    const fail = await started(start);
    engines[0]?.failNetwork();
    expect(fail).toHaveBeenCalledTimes(1);
    expect(fail.mock.calls[0]?.[1]).toBe(true);
    expect(fail.mock.calls[0]?.[2]).toBeUndefined();
  });
});
