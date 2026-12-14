import { describe, expect, it } from 'vitest';
import { ALTCHA_EXPIRY_MARGIN_MS, altchaExpiresSoon } from '~/utils/altcha';

const NOW = 1_800_000_000_000;

/** A payload of the shape the widget sends, for a challenge that expires at `expiresAt` (unix seconds). */
function payload(expiresAt?: number): string {
  return btoa(JSON.stringify({
    challenge: { parameters: { algorithm: 'PBKDF2/SHA-256', expiresAt }, signature: 'signature' },
    solution: { counter: 2, derivedKey: 'key' },
  }));
}

describe('altchaExpiresSoon', () => {
  it('keeps a solution whose challenge has more than the margin left', () => {
    expect(altchaExpiresSoon(payload((NOW + ALTCHA_EXPIRY_MARGIN_MS) / 1000 + 1), NOW)).toBe(false);
  });

  it('drops a solution whose challenge expires within the margin', () => {
    expect(altchaExpiresSoon(payload((NOW + ALTCHA_EXPIRY_MARGIN_MS) / 1000 - 1), NOW)).toBe(true);
  });

  it('drops a solution whose challenge has already expired', () => {
    expect(altchaExpiresSoon(payload(NOW / 1000 - 600), NOW)).toBe(true);
  });

  it('leaves a challenge without an expiry, or a payload it cannot read, to the backend', () => {
    expect(altchaExpiresSoon(payload(), NOW)).toBe(false);
    expect(altchaExpiresSoon('not base64 json', NOW)).toBe(false);
    expect(altchaExpiresSoon(btoa('{"challenge":null}'), NOW)).toBe(false);
  });
});
