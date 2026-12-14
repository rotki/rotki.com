import { z } from 'zod';

/**
 * How long before its challenge expires a held ALTCHA solution is no longer sent. The request still
 * has to reach the backend, and the browser's clock can be a bit behind the backend's.
 */
export const ALTCHA_EXPIRY_MARGIN_MS = 60_000;

const PayloadSchema = z.object({
  challenge: z.object({
    parameters: z.object({
      /** Unix seconds, set when the backend gives its challenges a lifetime. */
      expiresAt: z.number().optional(),
    }),
  }),
});

/** When the challenge a payload solved expires, in milliseconds, or undefined if it does not say. */
function payloadExpiry(payload: string): number | undefined {
  try {
    const parsed = PayloadSchema.safeParse(JSON.parse(atob(payload)));
    const expiresAt = parsed.success ? parsed.data.challenge.parameters.expiresAt : undefined;
    return expiresAt === undefined ? undefined : expiresAt * 1000;
  }
  catch {
    return undefined;
  }
}

/**
 * The solved challenge expires within `marginMs`, so the backend may refuse it by the time the
 * request arrives. A payload that names no expiry, or cannot be read, is left to the backend.
 */
export function altchaExpiresSoon(payload: string, now: number = Date.now(), marginMs: number = ALTCHA_EXPIRY_MARGIN_MS): boolean {
  const expiry = payloadExpiry(payload);
  return expiry !== undefined && expiry - now < marginMs;
}
