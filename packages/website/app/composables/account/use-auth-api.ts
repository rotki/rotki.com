import type { UpdateProfileResponse } from '~/types';
import type { LoginCredentials, LoginFailure } from '~/types/login';
import { FetchError } from 'ofetch';
import { z } from 'zod';
import { useFetchWithCsrf } from '~/composables/use-fetch-with-csrf';
import { getErrorMessage } from '~/utils/api-error-handling';
import { useLogger } from '~/utils/use-logger';

/** How the backend rejects a missing, expired or reused ALTCHA payload. */
const CaptchaErrorSchema = z.object({ message: z.object({ captcha: z.array(z.string()).min(1) }) });

function getCaptchaError(error: unknown): string | undefined {
  if (!(error instanceof FetchError) || error.status !== 400)
    return undefined;
  return CaptchaErrorSchema.safeParse(error.data).data?.message.captcha[0];
}

const MessageSchema = z.object({ message: z.string().min(1) });

/** Seconds from a `Retry-After` header; the backend sends a number, never an HTTP date. */
function getRetryAfter(error: FetchError): number | undefined {
  const seconds = Number(error.response?.headers.get('Retry-After'));
  return Number.isFinite(seconds) && seconds > 0 ? seconds : undefined;
}

/**
 * A 403 means right credentials on an unverified account, and a 429 too many attempts. Both carry a
 * message the backend wrote for the user.
 */
function toRefusal(error: FetchError): LoginFailure | undefined {
  const message = MessageSchema.safeParse(error.data).data?.message;
  if (!message)
    return undefined;
  if (error.status === 403)
    return { reason: 'unverified', message };
  if (error.status === 429)
    return { reason: 'throttled', message, retryAfter: getRetryAfter(error) };
  return undefined;
}

function toLoginFailure(error: unknown): LoginFailure {
  const refusal = error instanceof FetchError ? toRefusal(error) : undefined;
  if (refusal)
    return refusal;
  const captchaError = getCaptchaError(error);
  if (captchaError)
    return { reason: 'invalid', message: captchaError };
  if (error instanceof FetchError && error.status === 400)
    return { reason: 'invalid', message: getErrorMessage(error) };
  return { reason: 'error', message: getErrorMessage(error) };
}

/**
 * Authentication API composable
 * Handles user authentication operations
 */
export function useAuthApi() {
  const logger = useLogger('auth-api');
  const { fetchWithCsrf } = useFetchWithCsrf();

  /**
   * Login user with credentials. Resolves to undefined on success.
   */
  const login = async ({ captcha, password, username }: LoginCredentials): Promise<LoginFailure | undefined> => {
    try {
      await fetchWithCsrf<string>('/webapi/login/', {
        body: {
          captcha,
          password,
          username,
        },
        credentials: 'include',
        method: 'POST',
        // A retry would resend the captcha the first try already used up, and report that
        retry: 0,
      });
      return undefined;
    }
    catch (error: any) {
      logger.error('Login failed:', error);
      return toLoginFailure(error);
    }
  };

  /**
   * Logout user (call logout API)
   */
  const logout = async (): Promise<boolean> => {
    try {
      await fetchWithCsrf<UpdateProfileResponse>('/webapi/logout/', {
        method: 'POST',
      });
      return true;
    }
    catch (error) {
      logger.error('Logout API call failed:', error);
      return false;
    }
  };

  return {
    login,
    logout,
  };
}
