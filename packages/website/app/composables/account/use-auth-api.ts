import type { UpdateProfileResponse } from '~/types';
import type { LoginCredentials } from '~/types/login';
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

/**
 * Authentication API composable
 * Handles user authentication operations
 */
export function useAuthApi() {
  const logger = useLogger('auth-api');
  const { fetchWithCsrf } = useFetchWithCsrf();

  /**
   * Login user with credentials
   */
  const login = async ({ captcha, password, username }: LoginCredentials): Promise<string> => {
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
      return '';
    }
    catch (error: any) {
      logger.error('Login failed:', error);
      return getCaptchaError(error) ?? getErrorMessage(error);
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
