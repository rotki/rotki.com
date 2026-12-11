import { afterEach, assert, describe, expect, it, vi } from 'vitest';

import { createFetchError } from '../../utils';

const mockFetchWithCsrf = vi.fn();

vi.mock('~/composables/use-fetch-with-csrf', () => ({
  useAuthHintCookie: () => ({ value: undefined }),
  useFetchWithCsrf: () => ({
    fetchWithCsrf: mockFetchWithCsrf,
    setHooks: vi.fn(),
  }),
  useSessionIdCookie: () => ({ value: undefined }),
}));

describe('useCryptoPaymentApi', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  describe('deletePendingPayment', () => {
    it('returns success when the backend confirms the deletion', async () => {
      mockFetchWithCsrf.mockResolvedValueOnce({ result: true });

      const { useCryptoPaymentApi } = await import('~/modules/checkout/composables/use-crypto-payment-api');
      const { deletePendingPayment } = useCryptoPaymentApi();

      const result = await deletePendingPayment();

      assert(result.ok);
      expect(result.value).toBe(true);
      expect(mockFetchWithCsrf).toHaveBeenCalledWith(
        '/webapi/2/crypto/payment/pending/',
        expect.objectContaining({ method: 'DELETE' }),
      );
    });

    it('treats a 409 (no pending payment after a failed creation) as success so the Back button is not blocked', async () => {
      mockFetchWithCsrf.mockRejectedValueOnce(
        createFetchError(409, { message: 'No pending payment found for kelsos', result: false }),
      );

      const { useCryptoPaymentApi } = await import('~/modules/checkout/composables/use-crypto-payment-api');
      const { deletePendingPayment } = useCryptoPaymentApi();

      const result = await deletePendingPayment();

      assert(result.ok);
      expect(result.value).toBe(true);
    });

    it('still surfaces other failures (e.g. 500) as errors', async () => {
      mockFetchWithCsrf.mockRejectedValueOnce(createFetchError(500));

      const { useCryptoPaymentApi } = await import('~/modules/checkout/composables/use-crypto-payment-api');
      const { deletePendingPayment } = useCryptoPaymentApi();

      const result = await deletePendingPayment();

      assert(!result.ok);
      expect(result.error._tag).toBe('ServerError');
    });
  });

  describe('switching while the backend refuses the cancel', () => {
    const message = 'You have changed your crypto payment too many times. Please pay the current request or try again in an hour.';

    it.each([
      {
        name: 'switchCryptoPlan',
        cancelUrl: '/webapi/2/crypto/payment/pending/',
        params: { planId: 6, cryptocurrencyIdentifier: 'eth:ETH' },
      },
      {
        name: 'switchCryptoUpgradePlan',
        cancelUrl: '/webapi/2/crypto/upgrade/cancel',
        params: { planId: 6, cryptocurrencyIdentifier: 'eth:ETH', subscriptionId: 'sub-1' },
      },
    ] as const)('$name shows the backend\'s message on a 429 and creates no new request', async ({ name, cancelUrl, params }) => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      mockFetchWithCsrf.mockRejectedValueOnce(createFetchError(429, { message, result: false }));

      const { useCryptoPaymentApi } = await import('~/modules/checkout/composables/use-crypto-payment-api');
      const api = useCryptoPaymentApi();

      const result = name === 'switchCryptoPlan'
        ? await api.switchCryptoPlan(params)
        : await api.switchCryptoUpgradePlan({ ...params, subscriptionId: 'sub-1' });

      assert(!result.ok);
      expect(result.error).toEqual({ _tag: 'Rejected', message });
      expect(mockFetchWithCsrf).toHaveBeenCalledOnce();
      expect(mockFetchWithCsrf).toHaveBeenCalledWith(cancelUrl, expect.anything());
    });
  });
});
