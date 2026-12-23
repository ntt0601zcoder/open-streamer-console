import { describe, expect, it } from 'vitest';
import schemaText from '../../../api/schema.ts?raw';
import { streamSchemaPaths } from '../../../test/schemaPaths';
import { FIELD_PATHS, SECTIONS, sectionOf, sectionsFor } from './sections';

describe('sections', () => {
  it("FIELD_PATHS is exactly the Stream schema's leaves", () => {
    expect(new Set(FIELD_PATHS).size).toBe(FIELD_PATHS.length);
    expect([...FIELD_PATHS].sort()).toEqual(streamSchemaPaths(schemaText));
  });

  it('the twelve sections, in order; an older server has no live segments', () => {
    expect(SECTIONS.map((s) => s.id)).toEqual([
      'general',
      'inputs',
      'tracks',
      'outputs',
      'protection',
      'policy',
      'push',
      'transcoder',
      'watermark',
      'dvr',
      'live',
      'thumbnail',
    ]);
    expect(sectionsFor(true)).toBe(SECTIONS);
    expect(SECTIONS.filter((s) => !sectionsFor(false).includes(s)).map((s) => s.id)).toEqual(['live']);
    expect(SECTIONS.find((s) => s.id === 'protection')?.title).toBe('Play protection');
  });

  it('playback_policy is in the policy section', () => {
    expect(SECTIONS.find((s) => s.id === 'policy')).toEqual({
      id: 'policy',
      title: 'Playback policy',
      units: ['playback_policy'],
      paths: ['playback_policy'],
    });
    expect(sectionOf('playback_policy')).toBe('policy');
  });

  it('sectionOf maps 422 paths: inputs.2.url to inputs, inputs.0.headers.Host to inputs, outputs.push.0.url to push, transcode.renditions.1.height to transcoder, transcode to transcoder', () => {
    expect(sectionOf('inputs.2.url')).toBe('inputs');
    expect(sectionOf('inputs.0.headers.Host')).toBe('inputs');
    expect(sectionOf('outputs.push.0.url')).toBe('push');
    expect(sectionOf('outputs.push.0')).toBe('push');
    expect(sectionOf('transcode.renditions.1.height')).toBe('transcoder');
    expect(sectionOf('transcode')).toBe('transcoder');
    expect(sectionOf('transcode.watermark.text')).toBe('watermark');
    expect(sectionOf('outputs')).toBe('outputs');
    expect(sectionOf('outputs.srt_passphrase')).toBe('protection');
    expect(sectionOf('outputs.hls')).toBe('outputs');
    expect(sectionOf('dvr')).toBe('dvr');
    expect(sectionOf('dvr.renditions.0')).toBe('dvr');
    expect(sectionOf('live')).toBe('live');
    expect(sectionOf('tags.1')).toBe('general');
    expect(sectionOf('outputs.push.0.name')).toBe('push');
    expect(sectionOf('name')).toBe('general');
    expect(sectionOf('layout')).toBe('tracks');
    expect(sectionOf('inputs[].url')).toBe('inputs');
    expect(sectionOf('nonsense.path')).toBeNull();
  });

  it('sectionOf maps draft keys: inputs.@r3.url and inputs.@r3.headers.@r9.name to inputs, outputs.push.@r5.url to push, transcode.renditions.@r7.height to transcoder', () => {
    expect(sectionOf('inputs.@r3.url')).toBe('inputs');
    expect(sectionOf('inputs.@r3.headers.@r9.name')).toBe('inputs');
    expect(sectionOf('outputs.push.@r5.url')).toBe('push');
    expect(sectionOf('transcode.renditions.@r7.height')).toBe('transcoder');
  });
});
