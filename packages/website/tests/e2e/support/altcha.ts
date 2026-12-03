import type { Page } from '@playwright/test';
import { createChallenge, pbkdf2 } from 'altcha/lib';
import { z } from 'zod';

const PayloadSchema = z.object({
  challenge: z.object({ signature: z.string() }),
  solution: z.object({ counter: z.number(), derivedKey: z.string() }),
});

export const ALTCHA_ERROR = 'The captcha is not valid or has expired. Please try again.';

/**
 * Serves real ALTCHA challenges that the widget solves in a few milliseconds, so the login form
 * sends a payload of the same shape as in production. Only the backend checks the signature.
 */
export async function mockAltchaChallenge(page: Page): Promise<void> {
  await page.route('**/webapi/altcha/challenge/', async (route) => {
    const challenge = await createChallenge({
      algorithm: 'PBKDF2/SHA-256',
      cost: 1,
      counter: 2,
      deriveKey: pbkdf2.deriveKey,
      hmacSignatureSecret: 'e2e',
    });
    await route.fulfill({ json: challenge });
  });
}

/** The challenge signature of a payload the form sent, unique per solved challenge. */
export function captchaSignature(payload: unknown): string | undefined {
  if (typeof payload !== 'string')
    return undefined;
  const parsed = PayloadSchema.safeParse(JSON.parse(atob(payload)));
  return parsed.success ? parsed.data.challenge.signature : undefined;
}
