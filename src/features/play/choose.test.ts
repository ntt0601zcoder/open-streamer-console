import { afterEach, describe, expect, it, vi } from 'vitest';
import { chooseEngine, detectSupport, EXTERNAL_ONLY, noEngineText } from './choose';

const base = { mse: false, managedMse: false, nativeHls: false, needsToken: false };

describe('chooseEngine (R-CN20)', () => {
  it('hls.js chosen when MediaSource exists even if canPlayType says maybe', () => {
    expect(chooseEngine({ ...base, type: 'hls', mse: true, nativeHls: true })).toBe('hls.js');
    expect(chooseEngine({ ...base, type: 'hls', mse: true, nativeHls: true, needsToken: true })).toBe('hls.js');
  });

  it('ManagedMediaSource counts as MSE', () => {
    expect(chooseEngine({ ...base, type: 'hls', managedMse: true, nativeHls: true })).toBe('hls.js');
    expect(chooseEngine({ ...base, type: 'dash', managedMse: true })).toBe('dash.js');
  });

  it('no MSE + open stream → native', () => {
    expect(chooseEngine({ ...base, type: 'hls', nativeHls: true })).toBe('native');
  });

  it('no MSE + token → none', () => {
    expect(chooseEngine({ ...base, type: 'hls', nativeHls: true, needsToken: true })).toBe('none');
  });

  it('no MSE and no native HLS → none', () => {
    expect(chooseEngine({ ...base, type: 'hls' })).toBe('none');
  });

  it('dash without MSE → none', () => {
    expect(chooseEngine({ ...base, type: 'dash', nativeHls: true })).toBe('none');
    expect(chooseEngine({ ...base, type: 'dash', mse: true })).toBe('dash.js');
  });

  it('httpts plays with mpegts.js wherever MediaSource or ManagedMediaSource exists', () => {
    expect(chooseEngine({ ...base, type: 'httpts', mse: true })).toBe('mpegts.js');
    expect(chooseEngine({ ...base, type: 'httpts', managedMse: true })).toBe('mpegts.js');
    expect(chooseEngine({ ...base, type: 'httpts', mse: true, needsToken: true, nativeHls: true })).toBe('mpegts.js');
  });

  it('httpts without MSE has no engine, and its text names HTTP-TS', () => {
    expect(chooseEngine({ ...base, type: 'httpts' })).toBe('none');
    expect(chooseEngine({ ...base, type: 'httpts', nativeHls: true })).toBe('none');
    expect(noEngineText('httpts', false)).toBe(
      "This browser can't play HTTP-TS in the page: use HLS, or an external player.",
    );
    expect(noEngineText('httpts', true)).toBe(EXTERNAL_ONLY);
  });
});

describe('detectSupport', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("reads the browser's MediaSource, ManagedMediaSource and native HLS", () => {
    vi.stubGlobal('MediaSource', { isTypeSupported: () => true });
    vi.stubGlobal('ManagedMediaSource', undefined);
    const canPlay = vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockReturnValue('maybe');
    expect(detectSupport()).toEqual({ mse: true, managedMse: false, nativeHls: true });
    expect(canPlay).toHaveBeenCalledWith('application/vnd.apple.mpegurl');
  });

  it('jsdom alone has none of them', () => {
    vi.stubGlobal('MediaSource', undefined);
    vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockReturnValue('');
    expect(detectSupport()).toEqual({ mse: false, managedMse: false, nativeHls: false });
  });

  it('a ManagedMediaSource without MediaSource (iOS 17.1+)', () => {
    vi.stubGlobal('MediaSource', undefined);
    vi.stubGlobal('ManagedMediaSource', vi.fn());
    vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockReturnValue('probably');
    expect(detectSupport()).toEqual({ mse: false, managedMse: true, nativeHls: true });
  });
});
