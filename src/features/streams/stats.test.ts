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
    const since = Date.parse(st.since ?? '');
    expect(MEASURE_MS).toBe(10_000);
    expect(measuring(st, since + 9_999)).toBe(true);
    expect(measuring(st, since + 10_000)).toBe(false);
    expect(measuring(statsStatus('a', { since: null }), since + 60_000)).toBe(true);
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
