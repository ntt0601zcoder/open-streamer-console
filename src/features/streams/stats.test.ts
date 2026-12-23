import { describe, expect, it } from 'vitest';
import { status } from '../../test/streams';
import { renditionStat, statsStatus, trackStat } from '../../test/v201';
import {
  activeStat,
  canSwitch,
  formatKbps,
  hasStats,
  INPUT_STATE_TONE,
  INPUT_STATE_WORD,
  ingestKbps,
  lossText,
  MEASURE_MS,
  measuring,
  noteGeneration,
  qualityOf,
  renditionLine,
  trackLine,
} from './stats';

describe('stats', () => {
  it('hasStats and canSwitch: false for the older-server shape, true for a v2.0.1 status', () => {
    expect(hasStats(status('a'))).toBe(false);
    expect(canSwitch(status('a'))).toBe(false);
    expect(hasStats(undefined)).toBe(false);
    expect(canSwitch(undefined)).toBe(false);
    expect(hasStats(statsStatus('a'))).toBe(true);
    expect(canSwitch(statsStatus('a'))).toBe(true);
  });

  it('ingestKbps reads the active input, or null', () => {
    expect(ingestKbps(statsStatus('a'))).toBe(4500);
    expect(ingestKbps(statsStatus('a', { active_input: -1 }))).toBeNull();
    expect(ingestKbps(status('a'))).toBeNull();
    expect(activeStat(statsStatus('a'))?.state).toBe('active');
    expect(activeStat(statsStatus('a', { active_input: 3 }))).toBeNull();
  });

  it('a new generation says Measuring…, not an amber dash', () => {
    const st = statsStatus('a');
    const t0 = Date.parse(st.since ?? '');
    const seen = noteGeneration(undefined, st, t0);
    expect(MEASURE_MS).toBe(10_000);
    expect(measuring(st, t0 + 9_999, seen)).toBe(true);
    expect(measuring(st, t0 + 10_000, seen)).toBe(false);
    // Between generations.
    expect(measuring(statsStatus('a', { since: null }), t0 + 60_000, seen)).toBe(true);
  });

  describe('the measuring window is the browser clock alone, whatever the server clock says', () => {
    const MIN = 60_000;
    const T0 = Date.parse('2026-12-07T08:00:00Z');
    /** A status whose generation started at the server time ms after T0; the browser's clock is at T0 then. */
    const gen = (ms: number) => statsStatus('a', { since: new Date(T0 + ms).toISOString() });

    it.each([
      ['2 min behind the server', 2 * MIN],
      ['in step', 0],
      ['2 min ahead of it', -2 * MIN],
      ['a day behind it', 1440 * MIN],
    ])('a browser %s measures a new generation for 10 s', (_what, skew) => {
      const st = gen(skew);
      const seen = noteGeneration(undefined, st, T0);
      expect(measuring(st, T0, seen)).toBe(true);
      expect(measuring(st, T0 + 9_999, seen)).toBe(true);
      expect(measuring(st, T0 + 10_000, seen)).toBe(false);
      // A read again changes nothing: the window runs from the first sight.
      expect(noteGeneration(seen, st, T0 + 5_000)).toBe(seen);
    });

    it('a stream long up when first read is not measuring', () => {
      const st = gen(-10 * MIN);
      expect(measuring(st, T0, noteGeneration(undefined, st, T0))).toBe(false);
      const later = gen(-10 * MIN + 1);
      expect(measuring(later, T0, noteGeneration(undefined, later, T0))).toBe(true);
    });

    it('a generation seen to begin is new, even to a browser an hour ahead', () => {
      const old = gen(-600 * MIN);
      const next = gen(-60 * MIN);
      const seen = noteGeneration(noteGeneration(undefined, old, T0), next, T0 + 5_000);
      expect(measuring(next, T0 + 5_000, seen)).toBe(true);
      expect(measuring(next, T0 + 15_000, seen)).toBe(false);
      // The same after a read between two generations, as a stream just enabled gives.
      const none = statsStatus('a', { since: null });
      const enabled = noteGeneration(noteGeneration(undefined, none, T0), next, T0 + 5_000);
      expect(measuring(next, T0 + 5_000, enabled)).toBe(true);
    });

    it('a status of another generation than the one noted is judged as first read', () => {
      const seen = noteGeneration(undefined, gen(0), T0);
      expect(measuring(gen(-600 * MIN), T0 + 1_000, seen)).toBe(false);
      expect(measuring(gen(-MIN), T0 + 1_000, seen)).toBe(true);
      expect(measuring(gen(-600 * MIN), T0, undefined)).toBe(false);
    });
  });

  it('formatKbps writes a rate as formatBitrate does', () => {
    expect(formatKbps(900)).toBe('900 kbit/s');
    expect(formatKbps(4500)).toBe('4.5 Mbit/s');
  });

  it('qualityOf names the tallest video track', () => {
    const v = (width: number, height: number) => trackStat({ width, height });
    expect(qualityOf([v(3840, 2160)])).toEqual({ label: '4K', title: '3840×2160' });
    expect(qualityOf([v(2560, 1440)])?.label).toBe('FHD');
    expect(qualityOf([v(1920, 1080)])?.label).toBe('FHD');
    expect(qualityOf([v(1280, 720)])?.label).toBe('HD');
    expect(qualityOf([v(854, 480)])?.label).toBe('SD');
    expect(qualityOf([trackStat({ kind: 'audio' })])).toBeNull();
    expect(qualityOf([{ track: 0, kind: 'video', codec: 'h264', bitrate_kbps: 0 }])).toBeNull();
    expect(qualityOf([])).toBeNull();
    expect(qualityOf([v(1280, 720), v(3840, 2160), trackStat({ kind: 'audio' })])).toEqual({
      label: '4K',
      title: '3840×2160',
    });
  });

  it('trackLine writes a video and an audio track', () => {
    expect(trackLine(trackStat())).toBe('H.264 · 1920×1080 · 29.97 fps · 4.5 Mbit/s');
    expect(trackLine({ track: 0, kind: 'video', codec: 'h264', width: 1920, height: 1080, bitrate_kbps: 0 })).toBe(
      'H.264 · 1920×1080',
    );
    expect(trackLine(trackStat({ fps: 25 }))).toBe('H.264 · 1920×1080 · 25 fps · 4.5 Mbit/s');
    expect(
      trackLine({ track: 1, kind: 'audio', codec: 'aac', channels: 2, sample_rate: 48_000, bitrate_kbps: 128 }),
    ).toBe('AAC · 48 kHz · 2 ch · 128 kbit/s');
    expect(
      trackLine({ track: 1, kind: 'audio', codec: 'aac', channels: 2, sample_rate: 44_100, bitrate_kbps: 128 }),
    ).toBe('AAC · 44.1 kHz · 2 ch · 128 kbit/s');
    expect(trackLine({ track: 0, kind: 'video', codec: 'av1' })).toBe('AV1');
    expect(
      trackLine({ track: 1, kind: 'audio', codec: 'aac', channels: 1, sample_rate: 22_050, bitrate_kbps: 64 }),
    ).toBe('AAC · 22.1 kHz · 1 ch · 64 kbit/s');
  });

  it('an empty codec leaves no empty part and no leading separator', () => {
    expect(trackLine(trackStat({ codec: '' }))).toBe('1920×1080 · 29.97 fps · 4.5 Mbit/s');
    expect(trackLine({ track: 1, kind: 'audio', codec: '', sample_rate: 48_000 })).toBe('48 kHz');
    const r = renditionStat('720p', { speed: null, tracks: [trackStat({ codec: '', width: 1280, height: 720 })] });
    expect(renditionLine(r).startsWith('720p · 1280×720')).toBe(true);
    expect(renditionLine({ ...r, label: '' }).startsWith('1280×720')).toBe(true);
  });

  it('renditionLine writes a rung with its rate against its target', () => {
    const r720 = renditionStat('720p', {
      target_bitrate_kbps: 2500,
      bitrate_kbps: 2400,
      fps: 29.97,
      speed: 1,
      tracks: [trackStat({ width: 1280, height: 720 })],
    });
    expect(renditionLine(r720)).toBe('720p · H.264 · 1280×720 · 29.97 fps · 2.4 of 2.5 Mbit/s · 1.00×');
    expect(renditionLine({ ...r720, speed: null })).toBe('720p · H.264 · 1280×720 · 29.97 fps · 2.4 of 2.5 Mbit/s');
    expect(renditionLine({ ...r720, bitrate_kbps: 900 })).toBe(
      '720p · H.264 · 1280×720 · 29.97 fps · 900 kbit/s of 2.5 Mbit/s · 1.00×',
    );
    const {
      target_bitrate_kbps: _,
      fps: __,
      ...copy
    } = renditionStat('copy', {
      bitrate_kbps: 4500,
      speed: null,
      tracks: [trackStat()],
    });
    expect(renditionLine(copy)).toBe('copy · H.264 · 1920×1080 · 4.5 Mbit/s');
  });

  it('INPUT_STATE_WORD and INPUT_STATE_TONE name every input state', () => {
    expect(INPUT_STATE_WORD).toEqual({
      active: 'Active',
      standby: 'Standby',
      opening: 'Opening',
      backoff: 'Retrying',
      idle: 'Idle',
    });
    expect(INPUT_STATE_TONE).toEqual({
      active: 'program',
      standby: 'standby',
      opening: 'standby',
      backoff: 'tally',
      idle: 'off',
    });
  });

  it('lossText writes the share lost, or that nothing was', () => {
    expect(lossText({ lost: 15, received: 12_480 })).toBe('0.12 % lost (15 of 12,495)');
    expect(lossText({ lost: 0, received: 12_480 })).toBe('No loss (12,480 received)');
    expect(lossText({ lost: 0, received: 0 })).toBe('Nothing received yet');
  });
});
