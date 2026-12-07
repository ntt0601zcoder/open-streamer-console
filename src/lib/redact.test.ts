import { describe, expect, it } from 'vitest';
import { MASK, redactUrl, secretName } from './redact';

describe('redactUrl', () => {
  it('masks token= in a query', () => {
    expect(redactUrl('https://h/x?token=abc&b=1')).toBe('https://h/x?token=xxxxx&b=1');
    expect(redactUrl('https://h/x?a=1&Token=abc')).toBe('https://h/x?a=1&Token=xxxxx');
    expect(redactUrl('https://h/x?token=')).toBe('https://h/x?token=xxxxx');
  });

  it('masks token= inside an SRT stream ID', () => {
    expect(redactUrl('srt://h:1?streamid=#!::r=live/c?token=abc,m=request')).toBe(
      'srt://h:1?streamid=#!::r=live/c?token=xxxxx,m=request',
    );
    expect(redactUrl('srt://h:1?streamid=%23!%3A%3Ar%3Dlive%2Fc%3Ftoken%3Dabc%2Cm%3Drequest')).toBe(
      'srt://h:1?streamid=%23!%3A%3Ar%3Dlive%2Fc%3Ftoken%3Dxxxxx%2Cm%3Drequest',
    );
  });

  it('masks other credential names, and leaves plain ones', () => {
    expect(redactUrl('srt://h:1?passphrase=s3cret&latency=200')).toBe('srt://h:1?passphrase=xxxxx&latency=200');
    expect(redactUrl('https://h/x?name=cam1&dur=60')).toBe('https://h/x?name=cam1&dur=60');
    expect(redactUrl('srt://h:1?streamid=#!::r=live/token=abc')).toBe('srt://h:1?streamid=#!::r=live/token=xxxxx');
    expect(redactUrl('srt://h:1?passphrase=a/b c')).toBe('srt://h:1?passphrase=xxxxx c');
  });

  it('removes the userinfo', () => {
    const r = redactUrl('rtsp://alice:pw1@cam.example:554/live?x=1');
    expect(r).toBe(`rtsp://${MASK}@cam.example:554/live?x=1`);
    expect(r).not.toContain('alice');
    expect(r).not.toContain('pw1');
    expect(redactUrl('http://bob@h/')).toBe(`http://${MASK}@h/`);
  });

  it('is idempotent', () => {
    for (const u of [
      'https://h/x?token=abc&b=1',
      'srt://h:1?streamid=#!::r=live/c?token=abc,m=request',
      'rtsp://a:b@h/x?token=t#k=v',
      'not a url token=abc',
      '',
    ]) {
      const once = redactUrl(u);
      expect(redactUrl(once)).toBe(once);
    }
  });
});

describe('secretName', () => {
  it('follows the server words', () => {
    for (const n of ['token', 'TOKEN', 'passphrase', 'api_key', 'sig', 'jwt']) expect(secretName(n)).toBe(true);
    for (const n of ['name', 'dur', 'm', 'r', 'from', 'streamid']) expect(secretName(n)).toBe(false);
  });
});
