export interface LoginCredentials {
  readonly username: string;
  readonly password: string;
  /** ALTCHA payload, see components/common/AltchaWidget.client.vue */
  readonly captcha?: string;
}

/**
 * Why a sign in failed.
 *
 * - `invalid`: wrong credentials, or the backend refused the captcha.
 * - `unverified`: the credentials are right, but the account's e-mail address is not verified yet.
 * - `throttled`: too many attempts; `retryAfter` is the wait in seconds from the `Retry-After` header.
 * - `error`: anything else, such as the server failing.
 */
export interface LoginFailure {
  readonly reason: 'invalid' | 'unverified' | 'throttled' | 'error';
  readonly message: string;
  readonly retryAfter?: number;
}
