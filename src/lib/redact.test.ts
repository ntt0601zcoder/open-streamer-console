import { describe, expect, it } from 'vitest';
import { MASK, redactText, redactTyped, redactUrl, SECRET_NAMES, SECRET_PARTS, secretName } from './redact';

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

  it('masks a userinfo with @ in the password whole, to the last @ before / ? # (m6)', () => {
    expect(redactUrl('rtmp://user:p@ss@host/live/k')).toBe(`rtmp://${MASK}@host/live/k`);
    expect(redactUrl('rtmp://user:p@ss@host')).toBe(`rtmp://${MASK}@host`);
    // An @ after the authority is not userinfo.
    expect(redactUrl('rtmp://u:p@host/live/a@b?x=c@d')).toBe(`rtmp://${MASK}@host/live/a@b?x=c@d`);
    expect(redactUrl('http://host/x@y')).toBe('http://host/x@y');
  });

  it('a %26 ends a value only inside an escaped stream ID (m6)', () => {
    expect(redactUrl('https://h/x?password=a%26b&c=1')).toBe('https://h/x?password=xxxxx&c=1');
    expect(redactUrl('srt://h:1?passphrase=a%2Cb%3Bc%23d%3Fe')).toBe('srt://h:1?passphrase=xxxxx');
    // Inside an escaped stream ID the pairs are escaped: %26 and %2C separate them.
    expect(redactUrl('srt://h:1?streamid=%23!%3A%3Ar%3Dlive%26token%3Dabc%26m%3Dpublish&latency=1')).toBe(
      'srt://h:1?streamid=%23!%3A%3Ar%3Dlive%26token%3Dxxxxx%26m%3Dpublish&latency=1',
    );
  });

  it('is idempotent', () => {
    for (const u of [
      'https://h/x?token=abc&b=1',
      'srt://h:1?streamid=#!::r=live/c?token=abc,m=request',
      'rtsp://a:b@h/x?token=t#k=v',
      'not a url token=abc',
      'rtmp://user:p@ss@host/live',
      'https://h/x?password=a%26b',
      '',
    ]) {
      const once = redactUrl(u);
      expect(redactUrl(once)).toBe(once);
    }
  });
});

describe('redactUrl, the server cases', () => {
  it('masks every server secret name', () => {
    for (const n of ['wmsAuthSign', 'md5', 'loginpas', 'hdnts', 'x-sig', 'my.auth', 'AWSAccessKeyId']) {
      expect(redactUrl(`https://h/x?${n}=abc&b=1`)).toBe(`https://h/x?${n}=xxxxx&b=1`);
    }
    // A whole name inside a longer word is not one (signal is no sig).
    expect(redactUrl('https://h/x?signal=1&md5sum=2')).toBe('https://h/x?signal=1&md5sum=2');
  });

  it('masks s= after #!::, raw or escaped, and only there', () => {
    expect(redactUrl('srt://h:1?streamid=#!::r=live/c,s=sekrit')).toBe('srt://h:1?streamid=#!::r=live/c,s=xxxxx');
    expect(redactUrl('srt://h:1?streamid=#!::s=sekrit,r=live/c')).toBe('srt://h:1?streamid=#!::s=xxxxx,r=live/c');
    expect(redactUrl('srt://h:1?streamid=%23!%3A%3Ar%3Dlive%2Cs%3Dsekrit&latency=1')).toBe(
      'srt://h:1?streamid=%23!%3A%3Ar%3Dlive%2Cs%3Dxxxxx&latency=1',
    );
    expect(redactUrl('srt://h:1?streamid=%23%21%3a%3as%3Dsekrit')).toBe('srt://h:1?streamid=%23%21%3a%3as%3Dxxxxx');
    expect(redactUrl('https://h/x?s=1&a=2')).toBe('https://h/x?s=1&a=2');
    expect(redactUrl('srt://h:1?streamid=%23!%3A%3Ar%3Dlive&s=1')).toBe('srt://h:1?streamid=%23!%3A%3Ar%3Dlive&s=1');
  });

  it('masks the password of a MediaMTX stream ID', () => {
    expect(redactUrl('srt://h:1?streamid=read:live:u:pw')).toBe('srt://h:1?streamid=read:live:u:xxxxx');
    expect(redactUrl('srt://h:1?streamid=publish:cam:user:p:w&latency=1')).toBe(
      'srt://h:1?streamid=publish:cam:user:xxxxx&latency=1',
    );
    expect(redactUrl('srt://h:1?streamid=read%3Alive%3Au%3Apw')).toBe('srt://h:1?streamid=read%3Alive%3Au%3Axxxxx');
    expect(redactUrl('srt://h:1?streamid=read:live:u:')).toBe('srt://h:1?streamid=read:live:u:xxxxx');
    expect(redactUrl('srt://h:1?streamid=read:live')).toBe('srt://h:1?streamid=read:live');
    const once = redactUrl('srt://h:1?streamid=read:live:u:pw');
    expect(redactUrl(once)).toBe(once);
  });
});

describe('secretName', () => {
  it('holds exactly the server words (internal/redact/redact.go), so a drift fails', () => {
    expect(SECRET_PARTS).toEqual([
      'pass',
      'pwd',
      'psw',
      'secret',
      'token',
      'signature',
      'credential',
      'hmac',
      'jwt',
      'authorization',
      'sessionid',
      'accesskeyid',
    ]);
    expect(SECRET_NAMES).toEqual([
      'key',
      'pw',
      'sig',
      'auth',
      'authbasic',
      'loginpas',
      'hash',
      'md5',
      'hdnts',
      'hdnea',
      'wmsauthsign',
      'cred',
      'sid',
    ]);
  });

  it('takes s only after #!::', () => {
    expect(secretName('s')).toBe(false);
    expect(secretName('s', true)).toBe(true);
    expect(secretName('x_s', true)).toBe(true);
  });

  it('follows the server words', () => {
    for (const n of ['token', 'TOKEN', 'passphrase', 'api_key', 'sig', 'jwt']) expect(secretName(n)).toBe(true);
    for (const n of ['name', 'dur', 'm', 'r', 'from', 'streamid']) expect(secretName(n)).toBe(false);
  });
});

describe('redactText', () => {
  it('masks every URL inside free text and leaves the rest', () => {
    expect(redactText('input 1: rtmp://h/live?token=abc timed out; see http://u:p@h:1/x')).toBe(
      'input 1: rtmp://h/live?token=xxxxx timed out; see http://xxxxx@h:1/x',
    );
  });

  it('masks a bare secret pair outside any URL, and leaves plain ones (m6)', () => {
    expect(redactText('token=abc')).toBe('token=xxxxx');
    expect(redactText('no url here, token=abc')).toBe('no url here, token=xxxxx');
    expect(redactText('bad passphrase=s3cret; dur=60')).toBe('bad passphrase=xxxxx; dur=60');
    // A value runs to white space or a separator: a bracket may be part of a secret.
    expect(redactText('(passphrase=s3(cr)et)')).toBe('(passphrase=xxxxx');
    expect(redactText('key=v1 then http://h/x?token=t2 then sig=v3')).toBe(
      'key=xxxxx then http://h/x?token=xxxxx then sig=xxxxx',
    );
    expect(redactText('name=cam1 limit=5')).toBe('name=cam1 limit=5');
    const once = redactText('token=abc, see rtmp://u:p@ss@h/x');
    expect(redactText(once)).toBe(once);
  });
});

/** The server's redact.NetworkScheme, copied from internal/redact/redact.go of v2.0.1. */
const NETWORK_SCHEMES_SERVER = [
  'rtmp',
  'rtmps',
  'rtsp',
  'rtsps',
  'srt',
  'udp',
  'http',
  'https',
  'copy',
  'file',
  'rtmp+insecure',
  'rtmps+insecure',
  'rtsp+insecure',
  'rtsps+insecure',
  'http+insecure',
  'https+insecure',
];

describe('redactTyped', () => {
  it("an rtmp URL's stream key is cut to 2 characters: rtmp://h/live/abcdef reads rtmp://h/live/abxxxxx; a key of 2 characters reads xxxxx", () => {
    expect(redactTyped('rtmp://h/live/abcdef')).toBe('rtmp://h/live/abxxxxx');
    expect(redactTyped('rtmp://h/live/ab')).toBe('rtmp://h/live/xxxxx');
  });

  it('it is idempotent: rtmp://h/live/abxxxxx, rtmp://h/live/xxxxx and rtmp://h/live/=xxxxx are unchanged', () => {
    for (const u of ['rtmp://h/live/abxxxxx', 'rtmp://h/live/xxxxx', 'rtmp://h/live/=xxxxx'])
      expect(redactTyped(u)).toBe(u);
  });

  it('a typed key that ends in xxxxx is still cut: rtmp://h/live/S3cretKeyxxxxx reads rtmp://h/live/S3xxxxx', () => {
    expect(redactTyped('rtmp://h/live/S3cretKeyxxxxx')).toBe('rtmp://h/live/S3xxxxx');
  });

  it('a nested rtmp URL in a query value hides its key: http://gw/f?url=rtmp://h/live/key reads http://gw/f?url=rtmp://h/live/kexxxxx', () => {
    expect(redactTyped('http://gw/f?url=rtmp://h/live/key')).toBe('http://gw/f?url=rtmp://h/live/kexxxxx');
  });

  it('a percent-escaped nested rtmp URL is hidden whole: ?url=rtmp%3A%2F%2Fh%2Flive%2Fkey reads ?url=xxxxx', () => {
    expect(redactTyped('http://gw/f?url=rtmp%3A%2F%2Fh%2Flive%2Fkey&a=1')).toBe('http://gw/f?url=xxxxx&a=1');
  });

  it('a percent-escaped nested URL of any scheme is hidden whole: ?cb=ftp%3A%2F%2Fu%3Apw%40h reads ?cb=xxxxx', () => {
    expect(redactTyped('http://gw/f?cb=ftp%3A%2F%2Fu%3Apw%40h')).toBe('http://gw/f?cb=xxxxx');
    // A bare :// with an @ after it, escaped or not, is hidden whole too.
    expect(redactTyped('http://gw/f?cb=%3A%2F%2Fu%3Apw%40h')).toBe('http://gw/f?cb=xxxxx');
    expect(redactTyped('http://gw/f?cb=://u:pw@h')).toBe('http://gw/f?cb=xxxxx');
  });

  it('any scheme is enough, with no @ or = after it; a bare :// needs one', () => {
    // A scheme the console has no rule for, and nothing that looks like a credential: still hidden whole.
    expect(redactTyped('http://gw/f?cb=gopher%3A%2F%2Fh%2Fsecret-path')).toBe('http://gw/f?cb=xxxxx');
    expect(redactTyped('http://gw/f?cb=x-cb%3A%2F%2Fh')).toBe('http://gw/f?cb=xxxxx');
    // A bare :// with neither: no URL starts there, and the part stays as typed.
    expect(redactTyped('http://gw/f?cb=%3A%2F%2Fh%2Fp')).toBe('http://gw/f?cb=%3A%2F%2Fh%2Fp');
  });

  it('a nested URL with a password in the path or the fragment is masked where it stands', () => {
    const path = redactTyped('http://gw/f/rtsp://u:pw@cam/s');
    expect(path).not.toContain('pw');
    expect(path).toContain('http://gw/f/rtsp://');
    const frag = redactTyped('http://gw/f#rtsp://u:pw@cam/s');
    expect(frag).not.toContain('pw');
    expect(frag).toContain('#rtsp://');
  });

  it('a URL nested deeper than 8 levels is hidden whole', () => {
    let u = 'rtsp://u:pw@cam/s';
    for (let i = 0; i < 9; i++) u = `http://g${i}/f?u=${u}`;
    const out = redactTyped(u);
    expect(out).not.toContain('pw');
    expect(out).toContain(MASK);
  });

  it("rtsp:/user:pw@h/x?a=1 reads rtsp:xxxxx; rtsp://h/x and rtsp:?a and rtsp:#a are not rule 6's", () => {
    expect(redactTyped('rtsp:/user:pw@h/x?a=1')).toBe('rtsp:xxxxx');
    expect(redactTyped('rtsp://h/x')).toBe('rtsp://h/x');
    expect(redactTyped('rtsp:?a')).toBe('rtsp:?a');
    expect(redactTyped('rtsp:#a')).toBe('rtsp:#a');
  });

  it('rtsp:/user:pw@h/x reads rtsp:xxxxx', () => {
    expect(redactTyped('rtsp:/user:pw@h/x')).toBe('rtsp:xxxxx');
  });

  it.each(NETWORK_SCHEMES_SERVER)(
    '%s: is a network scheme, as on the server: nothing after a missing // shows',
    (scheme) => {
      expect(redactTyped(`${scheme}:user:s3cret@host/x.m3u8`)).toBe(`${scheme}:xxxxx`);
      // A host that no URL has: the server shows nothing past the scheme.
      expect(redactTyped(`${scheme}://ho st/x?sig=abc`)).toBe(`${scheme}://xxxxx`);
    },
  );

  it("rtmps+insecure and RTMP in capitals are cut too; an http URL's last segment is not", () => {
    expect(redactTyped('rtmps+insecure://h/live/abcdef')).toBe('rtmps+insecure://h/live/abxxxxx');
    expect(redactTyped('RTMP://h/live/abcdef')).toBe('RTMP://h/live/abxxxxx');
    expect(redactTyped('http://h/live/abcdef')).toBe('http://h/live/abcdef');
  });

  it('streamid=publish:live/key reads streamid=publish:live/kexxxxx, raw and percent-escaped', () => {
    expect(redactTyped('srt://h:9000?streamid=publish:live/key')).toBe('srt://h:9000?streamid=publish:live/kexxxxx');
    expect(redactTyped('srt://h:9000?streamid=publish%3Alive%2Fkey')).toBe(
      'srt://h:9000?streamid=publish%3Alive%2Fkexxxxx',
    );
  });

  it("#!::r=live/key,m=publish cuts the r value's key; with m=request it does not", () => {
    expect(redactTyped('srt://h:9000?streamid=#!::r=live/key,m=publish')).toBe(
      'srt://h:9000?streamid=#!::r=live/kexxxxx,m=publish',
    );
    expect(redactTyped('srt://h:9000?streamid=#!::r=live/key,m=request')).toBe(
      'srt://h:9000?streamid=#!::r=live/key,m=request',
    );
    expect(redactTyped('srt://h:9000?streamid=%23%21%3A%3Ar%3Dlive%2Fkey%2Cm%3Dpublish')).not.toContain('key%2C');
  });

  it('a URL with a network scheme that does not parse reads {scheme}://xxxxx', () => {
    expect(redactTyped('rtmp://a b/live/key')).toBe('rtmp://xxxxx');
    expect(redactTyped('http://exa mple/x?token=t')).toBe('http://xxxxx');
  });

  it('a password and a token= pair are masked as redactUrl masks them', () => {
    expect(redactTyped('rtsp://u:pw@h/s?token=abc')).toBe(redactUrl('rtsp://u:pw@h/s?token=abc'));
    expect(redactTyped('rtsp://u:pw@h/s?token=abc')).not.toMatch(/pw|abc/);
  });

  it('a VOD input and a plain URL come back as typed', () => {
    expect(redactTyped('movies://clips/a.mp4')).toBe('movies://clips/a.mp4');
    expect(redactTyped('http://127.0.0.1:9/osc.m3u8')).toBe('http://127.0.0.1:9/osc.m3u8');
  });
});
