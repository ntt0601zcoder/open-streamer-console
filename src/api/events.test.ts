import { describe, expect, it } from 'vitest';
import { familyOf, matchAny, matchPattern, OPT_IN_FAMILIES } from './events';

describe('event patterns', () => {
  it('mirror the server: * leaves out the opt-in families', () => {
    expect(OPT_IN_FAMILIES).toEqual(['session']);
    expect(familyOf('stream.started')).toBe('stream');
    expect(familyOf('bare')).toBe('bare');
    expect(matchPattern('*', 'stream.started')).toBe(true);
    expect(matchPattern('*', 'session.opened')).toBe(false);
    expect(matchPattern('session.*', 'session.opened')).toBe(true);
    expect(matchPattern('stream.*', 'session.opened')).toBe(false);
    expect(matchPattern('stream.started', 'stream.started')).toBe(true);
    expect(matchPattern('stream.started', 'stream.stopped')).toBe(false);
    expect(matchAny(['stream.stopped', 'session.*'], 'session.closed')).toBe(true);
    expect(matchAny([], 'stream.started')).toBe(false);
  });
});
