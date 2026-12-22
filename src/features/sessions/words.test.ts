import { describe, expect, it } from 'vitest';
import { countryName, endReasonWords } from './words';

describe('words', () => {
  it('countryName names a code, in any case, and leaves what is none', () => {
    expect(countryName('VN')).toBe('Vietnam');
    expect(countryName('gb')).toBe('United Kingdom');
    // Assigned to no country: the code stands for itself.
    expect(countryName('QX')).toBe('QX');
    for (const odd of ['', 'VNM', '1', 'v n']) expect(countryName(odd)).toBe(odd);
  });

  it('endReasonWords words listener_closed; the others stay as the server names them', () => {
    expect(endReasonWords('listener_closed')).toBe('its listener was closed or changed');
    expect(endReasonWords('idle')).toBe('idle');
  });
});
