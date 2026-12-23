import { redactText } from '../../lib/redact';

/** A session's country and the reason it ended, in words (server v2.0.1). */

const names = new Intl.DisplayNames(['en'], { type: 'region', fallback: 'code' });

/** Whether code has the form of an ISO 3166-1 alpha-2 code: two letters. */
export const isCountry = (code: string) => /^[A-Za-z]{2}$/.test(code);

/** A country's name in English ("Vietnam" for VN); the code as it came when it is none. */
export function countryName(code: string): string {
  return isCountry(code) ? (names.of(code.toUpperCase()) ?? code) : redactText(code);
}

/** Why a session ended: in words where the server's code says too little, else the code. */
export function endReasonWords(reason: string): string {
  return reason === 'listener_closed' ? 'its listener was closed or changed' : redactText(reason);
}
