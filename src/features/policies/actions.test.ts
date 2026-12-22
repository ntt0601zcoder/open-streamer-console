import { QueryClient } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../api/client';
import { signOut } from '../../api/session';
import { headerOf, json, mockFetch } from '../../test/http';
import { signInAs } from '../../test/render';
import { policy } from '../../test/v201';
import { APPLIED_TEXT, deletePolicy, inUseOf, policyPath, putPolicy, tagOf } from './actions';

afterEach(() => signOut('user'));

const keysOf = (client: QueryClient) => {
  const spy = vi.spyOn(client, 'invalidateQueries');
  return () => spy.mock.calls.map((c) => c[0]?.queryKey?.slice(2));
};

const ALL_READS = [['policies'], ['policy', 'geo-vn'], ['policy-status', 'geo-vn']];

describe('policy writes', () => {
  it('policyPath escapes the code', () => {
    expect(policyPath('geo-vn')).toBe('/api/v1/policies/geo-vn');
    expect(policyPath('a/b')).toBe('/api/v1/policies/a%2Fb');
  });

  it('putPolicy sends If-Match only when given, and JSON', async () => {
    await signInAs('editor');
    const p = policy('geo-vn', { deny_ips: ['10.0.0.0/8'] });
    const { calls } = mockFetch(() => json(200, { policy: p, applied: 'updated' }, { ETag: '"p2"' }));
    expect(await putPolicy(p, '"p1"')).toEqual({ result: { policy: p, applied: 'updated' }, etag: '"p2"' });
    await putPolicy(p, undefined);
    const puts = calls.filter((c) => c.init.method === 'PUT');
    expect(puts.map((c) => new URL(c.url).pathname)).toEqual(['/api/v1/policies/geo-vn', '/api/v1/policies/geo-vn']);
    expect(puts.map((c) => headerOf(c.init, 'If-Match'))).toEqual(['"p1"', null]);
    expect(puts.map((c) => headerOf(c.init, 'Content-Type'))).toEqual(['application/json', 'application/json']);
    expect(JSON.parse(String(puts[0]?.init.body))).toEqual(p);
  });

  it('deletePolicy sends If-Match', async () => {
    await signInAs('editor');
    const { calls } = mockFetch(() => new Response(null, { status: 204 }));
    await deletePolicy('geo-vn', '"p1"');
    const del = calls.find((c) => c.init.method === 'DELETE');
    expect(new URL(del?.url ?? '').pathname).toBe('/api/v1/policies/geo-vn');
    expect(headerOf(del?.init ?? {}, 'If-Match')).toBe('"p1"');
  });

  it('writes invalidate the policy reads', async () => {
    await signInAs('editor');
    mockFetch((_, init) =>
      init.method === 'DELETE'
        ? new Response(null, { status: 204 })
        : json(200, { policy: policy('geo-vn'), applied: 'unchanged' }),
    );
    const put = new QueryClient();
    const putKeys = keysOf(put);
    await putPolicy(policy('geo-vn'), undefined, put);
    expect(putKeys()).toEqual(expect.arrayContaining(ALL_READS));
    const del = new QueryClient();
    const delKeys = keysOf(del);
    await deletePolicy('geo-vn', undefined, del);
    expect(delKeys()).toEqual(expect.arrayContaining(ALL_READS));
  });

  it('a refused write invalidates nothing', async () => {
    await signInAs('editor');
    mockFetch(() => json(412, { error: { code: 'precondition_failed', message: 'changed', errors: [] } }));
    const client = new QueryClient();
    const keys = keysOf(client);
    await expect(deletePolicy('geo-vn', '"old"', client)).rejects.toMatchObject({ status: 412 });
    expect(keys()).toEqual([]);
  });

  it('tagOf answers the ETag of a policy still as shown, whatever its key order, and 412 for one that changed', async () => {
    await signInAs('editor');
    mockFetch(() => json(200, { name: 'Vietnam', code: 'geo-vn', deny_ips: ['::1'] }, { ETag: '"p1"' }));
    expect(await tagOf({ code: 'geo-vn', name: 'Vietnam', deny_ips: ['::1'] })).toBe('"p1"');
    await expect(tagOf({ code: 'geo-vn', name: 'Vietnam' })).rejects.toMatchObject({ status: 412 });
    await expect(
      tagOf({ code: 'geo-vn', name: 'Vietnam', deny_ips: ['::1'], require_token: true }),
    ).rejects.toMatchObject({ status: 412 });
  });
});

describe('inUseOf', () => {
  it("reads policy_in_use's details", () => {
    const err = new ApiError(409, 'policy_in_use', 'the policy is in use', [
      'stream cam1',
      'template cams',
      'stream b',
    ]);
    expect(inUseOf(err)).toEqual({ streams: ['cam1', 'b'], templates: ['cams'], more: 0 });
  });

  it('keeps how many names the server left out', () => {
    const err = new ApiError(409, 'policy_in_use', 'the policy is in use', ['stream and 9 more', 'and 52 more']);
    expect(inUseOf(err)).toEqual({ streams: ['and 9 more'], templates: [], more: 52 });
  });

  it('is null for any other error', () => {
    expect(inUseOf(new ApiError(412, 'precondition_failed', 'changed'))).toBeNull();
    expect(inUseOf(new ApiError(409, 'config_changed', 'changed'))).toBeNull();
    expect(inUseOf(new Error('x'))).toBeNull();
  });
});

it('APPLIED_TEXT words each outcome of a save', () => {
  expect(APPLIED_TEXT.created('p')).toBe('Created policy p.');
  expect(APPLIED_TEXT.updated('p')).toBe('Saved policy p.');
  expect(APPLIED_TEXT.unchanged('p')).toBe('Nothing changed in policy p.');
});
