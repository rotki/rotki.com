/**
 * Public values the Go server sends in `/env.js`, so they can change without a
 * new build. The keys match `Env` in `backend/internal/api/envjs/handler.go`.
 */
export interface RuntimeEnv {
  googleClientId: string;
  moneriumAuthBaseUrl: string;
  moneriumClientId: string;
  recaptchaSiteKey: string;
  walletConnectProjectId: string;
}

declare global {
  interface Window {
    /** Set by `/env.js`, which loads before the app. Missing when Nuxt serves the page alone. */
    __ROTKI_ENV__?: Partial<Record<keyof RuntimeEnv, unknown>>;
  }
}

const keys: readonly (keyof RuntimeEnv)[] = [
  'googleClientId',
  'moneriumAuthBaseUrl',
  'moneriumClientId',
  'recaptchaSiteKey',
  'walletConnectProjectId',
];

/**
 * Takes each value from `/env.js` when it is a non-empty string, and the build
 * value otherwise. The fallback keeps `nuxi dev` on its own, and a server
 * without the variable, working with the values from the Nuxt `.env`.
 */
export function resolveRuntimeEnv(fallback: RuntimeEnv, served: Window['__ROTKI_ENV__']): RuntimeEnv {
  const resolved: RuntimeEnv = { ...fallback };
  for (const key of keys) {
    const value = served?.[key];
    if (typeof value === 'string' && value !== '')
      resolved[key] = value;
  }
  return resolved;
}
