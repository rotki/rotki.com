import type { FetchError } from 'ofetch';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useAuthApi } from '~/composables/account/use-auth-api';
import { createFetchError } from '../../utils';

const mockFetchWithCsrf = vi.hoisted(() => vi.fn());

vi.mock('~/composables/use-fetch-with-csrf', () => ({
  useFetchWithCsrf: () => ({ fetchWithCsrf: mockFetchWithCsrf }),
}));

const credentials = { captcha: 'payload', password: 'p455w0rD', username: 'testuser' };

/** A fetch error carrying response headers, as ofetch builds it. */
function withHeaders(error: FetchError, headers: Record<string, string>): FetchError {
  Object.defineProperty(error, 'response', { value: new Response(null, { headers, status: error.status }) });
  return error;
}

describe('useAuthApi().login', () => {
  afterEach(() => {
    vi.resetAllMocks();
  });

  it('resolves to nothing when the backend signs the user in', async () => {
    mockFetchWithCsrf.mockResolvedValueOnce({});

    await expect(useAuthApi().login(credentials)).resolves.toBeUndefined();
  });

  it.each([
    {
      name: 'an unverified account (403)',
      error: createFetchError(403, { message: 'Verify your email address before signing in.' }),
      expected: { message: 'Verify your email address before signing in.', reason: 'unverified' },
    },
    {
      name: 'too many attempts (429), with the wait from Retry-After',
      error: withHeaders(createFetchError(429, { message: 'Too many login attempts. Please try again later.' }), { 'Retry-After': '900' }),
      expected: { message: 'Too many login attempts. Please try again later.', reason: 'throttled', retryAfter: 900 },
    },
    {
      name: 'too many attempts (429) without a Retry-After',
      error: createFetchError(429, { message: 'Too many login attempts. Please try again later.' }),
      expected: { message: 'Too many login attempts. Please try again later.', reason: 'throttled', retryAfter: undefined },
    },
    {
      name: 'wrong credentials (400), unchanged',
      error: withHeaders(createFetchError(400, { message: 'Unable to log in with provided credentials.', result: false }), {}),
      expected: { message: 'Unable to log in with provided credentials.', reason: 'invalid' },
    },
    {
      name: 'a refused captcha (400)',
      error: createFetchError(400, { message: { captcha: ['Captcha verification failed.'] } }),
      expected: { message: 'Captcha verification failed.', reason: 'invalid' },
    },
  ])('sorts $name', async ({ error, expected }) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mockFetchWithCsrf.mockRejectedValueOnce(error);

    await expect(useAuthApi().login(credentials)).resolves.toEqual(expected);
  });

  it('reads a 403 without a message as a server failure', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mockFetchWithCsrf.mockRejectedValueOnce(createFetchError(403));

    await expect(useAuthApi().login(credentials)).resolves.toMatchObject({ reason: 'error' });
  });
});
