import { describe, expect, it } from 'vitest';
import { json, mockFetch } from '../../../test/http';
import { signInAs } from '../../../test/render';
import { createStream, probeName } from './create';

const notFound = () => json(404, { error: { code: 'not_found', message: 'no such stream' } });

describe('create', () => {
  it('probeName: free when the record and its status are both 404; a record is taken; a status alone is a runtime stream', async () => {
    await signInAs('editor');
    mockFetch(() => notFound());
    expect(await probeName('n1')).toBeNull();
    mockFetch(() => json(200, { name: 'n1' }));
    expect(await probeName('n1')).toEqual({ name: 'n1', runtime: false });
    mockFetch((url) => (url.endsWith('/status') ? json(200, { name: 'n1', runtime: true }) : notFound()));
    expect(await probeName('n1')).toEqual({ name: 'n1', runtime: true });
  });

  it('probeName: any other answer throws', async () => {
    await signInAs('editor');
    mockFetch(() => json(500, { error: { code: 'internal', message: 'boom' } }));
    await expect(probeName('n1')).rejects.toThrow();
  });

  it('createStream sends a PUT without If-Match', async () => {
    await signInAs('editor');
    const { calls } = mockFetch((_url, init) =>
      json(201, { stream: JSON.parse(String(init.body)), applied: 'created' }, { ETag: '"n1"' }),
    );
    const r = await createStream('n1', { name: 'n1', inputs: [{ url: 'srt://a:1' }] });
    expect(r.applied).toBe('created');
    const put = calls[0];
    expect(put?.init.method).toBe('PUT');
    expect(new Headers(put?.init.headers).get('If-Match')).toBeNull();
  });
});
