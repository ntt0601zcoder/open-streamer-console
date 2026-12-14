import { describe, expect, it } from 'vitest';
import { streamSchemaPaths } from './schemaPaths';

const FIXTURE = `
export interface components {
    schemas: {
        DVR: {
            /** @description Hours. */
            retention_hours?: number;
        };
        Input: {
            headers?: {
                [key: string]: string;
            };
            pids?: number[];
            url: string;
        };
        Stream: {
            dvr?: components["schemas"]["DVR"];
            inputs?: components["schemas"]["Input"][];
            /** @description Which tracks: { video, audio }. */
            layout?: ("video" | "audio")[];
        };
    };
}
`;

describe('streamSchemaPaths', () => {
  it('a primitive array and an index-signature map are leaves without []; a nested ref recurses; an array of refs gets []', () => {
    expect(streamSchemaPaths(FIXTURE)).toEqual([
      'dvr.retention_hours',
      'inputs[].headers',
      'inputs[].pids',
      'inputs[].url',
      'layout',
    ]);
  });

  it('an unknown schema is an error, not an empty list', () => {
    expect(() => streamSchemaPaths('export interface components { schemas: {}; }')).toThrow(/Stream/);
  });
});
