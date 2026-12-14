import { useRuntimeConfig } from '#app';
import { resolveRuntimeEnv, type RuntimeEnv } from '~/utils/runtime-env';

/**
 * The public values served by `/env.js`, with the build values as fallback.
 *
 * @remarks
 * Only the browser sees `/env.js`. During prerendering the build values are
 * returned, so read these values where they are used on the client (OAuth
 * redirects, captcha, wallet), not in markup that is prerendered.
 */
export function useRuntimeEnv(): RuntimeEnv {
  const { public: config } = useRuntimeConfig();
  const fallback: RuntimeEnv = {
    googleClientId: config.googleClientId,
    moneriumAuthBaseUrl: config.moneriumAuthBaseUrl,
    moneriumClientId: config.moneriumAuthorizationCodeFlowClientId,
    recaptchaSiteKey: config.recaptcha.siteKey,
    walletConnectProjectId: config.walletConnect.projectId,
  };
  return resolveRuntimeEnv(fallback, typeof window === 'undefined' ? undefined : window.__ROTKI_ENV__);
}
