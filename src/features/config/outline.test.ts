import { describe, expect, it } from 'vitest';
import { EXAMPLE_CONFIG } from '../../test/config';
import { changedParts, errorTarget, lineTarget, outline, refTarget } from './outline';

const at = (yaml: string, needle: string) => {
  const i = yaml.indexOf(needle);
  if (i < 0) throw new Error(`no ${needle}`);
  return i;
};

describe('outline', () => {
  it("the example config's sections, templates, users with roles and streams, and streams, with positions", () => {
    const y = EXAMPLE_CONFIG;
    expect(outline(y)).toEqual([
      { label: 'version', kind: 'section', from: at(y, 'version: 1') },
      { label: 'server', kind: 'section', from: at(y, 'server:') },
      { label: 'users', kind: 'section', from: at(y, 'users:') },
      { label: 'ops', kind: 'user', from: at(y, 'name: ops'), meta: { role: 'editor', streams: null } },
      { label: 'grafana', kind: 'user', from: at(y, 'name: grafana'), meta: { role: 'viewer', streams: null } },
      {
        label: 'minter',
        kind: 'user',
        from: at(y, 'name: minter'),
        meta: { role: 'token', streams: ['cam1', 'lobby'] },
      },
      { label: 'sessions', kind: 'section', from: at(y, 'sessions:') },
      { label: 'templates', kind: 'section', from: at(y, 'templates:') },
      { label: 'cams', kind: 'template', from: at(y, 'name: cams') },
      { label: 'streams', kind: 'section', from: at(y, 'streams:\n') },
      { label: 'cam1', kind: 'stream', from: at(y, 'name: cam1') },
      { label: 'studio', kind: 'stream', from: at(y, 'name: studio') },
      { label: 'lobby', kind: 'stream', from: at(y, 'name: lobby') },
      { label: 'cam4', kind: 'stream', from: at(y, 'name: cam4') },
    ]);
  });

  it('flow entries, quoted names, a nameless entry and an empty streams list', () => {
    const y = 'users: [{name: "a b", role: editor, streams: []}]\nstreams:\n  - inputs: []\n  - name: \'x\'\n';
    expect(outline(y)).toEqual([
      { label: 'users', kind: 'section', from: 0 },
      { label: 'a b', kind: 'user', from: 8, meta: { role: 'editor', streams: [] } },
      { label: 'streams', kind: 'section', from: at(y, '\nstreams:') + 1 },
      { label: 'streams[0]', kind: 'stream', from: at(y, 'inputs: []') },
      { label: 'x', kind: 'stream', from: at(y, "name: 'x'") },
    ]);
  });

  it("an empty entry keeps its place, so the indices are the server's", () => {
    const y = 'streams:\n  -\n  - name: b\n  - just-a-scalar\n  - name: d\n';
    const streams = outline(y).filter((o) => o.kind === 'stream');
    expect(streams.map((o) => o.label)).toEqual(['streams[0]', 'b', 'streams[2]', 'd']);
    expect(errorTarget(y, 'streams[3] (d): x')).toBe(y.indexOf('name: d'));
    expect(errorTarget(y, 'streams[1] (b): x')).toBe(y.indexOf('name: b'));
    expect(streams[0]?.from).toBeGreaterThanOrEqual(y.indexOf('-'));
    expect(streams[0]?.from).toBeLessThan(y.indexOf('- name: b'));
  });

  it('a text that is no mapping has no outline', () => {
    expect(outline('')).toEqual([]);
    expect(outline('- a\n- b\n')).toEqual([]);
  });
});

describe('errorTarget', () => {
  const y = EXAMPLE_CONFIG;
  it('a line number goes to the start of that line', () => {
    const line3 = y.split('\n').slice(0, 2).join('\n').length + 1;
    expect(errorTarget(y, 'streams[3] (cam4): line 3: something')).toBe(line3);
    expect(errorTarget(y, 'line 1: x')).toBe(0);
    expect(errorTarget(y, 'line 100000: x')).toBeNull();
  });

  it('an entry reference goes to that entry', () => {
    expect(errorTarget(y, 'streams[3] (cam4).outputs.rtmp: needs server.rtmp.listen')).toBe(at(y, 'name: cam4'));
    expect(errorTarget(y, 'templates[0] (cams).inputs[0].url: x')).toBe(at(y, 'name: cams'));
    expect(errorTarget(y, 'users[2].streams[0]: no stream name')).toBe(at(y, 'name: minter'));
    expect(errorTarget(y, 'streams[9]: x')).toBeNull();
    expect(errorTarget(y, 'users: no editor')).toBeNull();
  });

  it('the line and the entry apart, each with how the error names it', () => {
    const m = 'streams[3] (cam4): line 3: x';
    expect(lineTarget(y, m)).toEqual({ name: 'line 3', at: y.indexOf('\n\n') + 1 });
    expect(refTarget(y, m)).toEqual({ name: 'streams[3]', at: at(y, 'name: cam4') });
    expect(lineTarget(y, 'streams[3]: x')).toBeNull();
    expect(refTarget(y, 'line 3: x')).toBeNull();
  });
});

describe('changedParts', () => {
  it('names the sections and entries an edit touched', () => {
    const y = EXAMPLE_CONFIG;
    expect(changedParts(y, y)).toEqual([]);
    const edited = y
      .replace('level: info', 'level: debug')
      .replace('rtmp: true', 'rtmp: false')
      .replace(/ {2}- name: studio\n[\s\S]*? {2}- name: lobby/, '  - name: lobby');
    expect(changedParts(y, edited)).toEqual(['server', 'stream cam4', 'stream studio']);
    expect(changedParts(y, `# top\n${y}`)).toEqual(['text outside every section']);
  });
});
