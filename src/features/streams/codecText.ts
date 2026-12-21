/**
 * Codec names as people write them, for the configuration cards
 * (config/values.ts) and the live statistics (stats.ts). A module of its
 * own so that those two can import each other's helpers without a cycle.
 */

/** Codec names as people write them; any other is upper-cased. */
export const CODEC_TEXT: Record<string, string> = {
  h264: 'H.264',
  h265: 'H.265',
  hevc: 'H.265',
  aac: 'AAC',
  opus: 'Opus',
  mp3: 'MP3',
  av1: 'AV1',
};

/** codec as people write it: "H.264", "AAC"; an unknown one upper-cased. */
export const codecText = (codec: string): string => CODEC_TEXT[codec.toLowerCase()] ?? codec.toUpperCase();
