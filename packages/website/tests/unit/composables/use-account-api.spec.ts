import type { Account, Address } from '@rotki/card-payment-common/schemas/account';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createI18n } from 'vue-i18n';
import en from '~~/i18n/locales/en.json';
import { useAccountApi } from '~/composables/account/use-account-api';
import { createFetchError } from '../../utils';

const mockFetchWithCsrf = vi.hoisted(() => vi.fn());

vi.mock('~/composables/use-fetch-with-csrf', () => ({
  useFetchWithCsrf: () => ({
    fetchWithCsrf: mockFetchWithCsrf,
  }),
}));

const address: Address = {
  address1: 'First street',
  address2: 'Second street',
  city: 'Berlin',
  companyName: 'rotki',
  country: 'DE',
  firstName: 'Alice',
  lastName: 'Example',
  movedOffline: false,
  postcode: '10115',
  vatId: 'DE123456789',
};

const account: Account = {
  address,
  apiKey: 'api-key',
  apiSecret: 'api-secret',
  canUsePremium: true,
  dateNow: '2026-07-17',
  email: 'alice@example.com',
  emailConfirmed: true,
  hasActiveSubscription: true,
  newsletterConsent: false,
  username: 'alice',
  vat: 19,
  vatIdStatus: 'Valid',
};

describe('useAccountApi', () => {
  afterEach(() => {
    mockFetchWithCsrf.mockReset();
  });

  it('reads the required newsletter consent from the account response', async () => {
    mockFetchWithCsrf.mockResolvedValue({ result: account });

    const result = await useAccountApi().getAccount();

    expect(result?.newsletterConsent).toBe(false);
  });

  it('returns the updated newsletter consent and address from the PATCH response', async () => {
    mockFetchWithCsrf.mockResolvedValue({
      result: {
        address,
        newsletterConsent: true,
      },
    });

    const result = await useAccountApi().updateProfile({
      firstName: 'Alice',
      newsletterConsent: true,
    });

    expect(mockFetchWithCsrf).toHaveBeenCalledWith('/webapi/account/', {
      body: {
        firstName: 'Alice',
        newsletterConsent: true,
      },
      method: 'PATCH',
    });
    expect(result).toEqual({
      profile: {
        address,
        newsletterConsent: true,
      },
      success: true,
    });
  });

  describe('resendVerificationCode', () => {
    const { t } = createI18n({ legacy: false, locale: 'en-US', messages: { 'en-US': en } }).global;

    it.each([
      ['paused (503)', 503, { message: 'Verification emails are temporarily paused. Please try again later.' }, 'Verification emails are temporarily paused. Please try again later.'],
      ['at capacity (429)', 429, { allowedIn: 6582, message: 'Verification emails are at capacity. Please try again later.' }, 'Verification emails are at capacity. Please try again later.\nYou can try again in 1 hour 50 minutes.'],
      ['limited without a message', 429, { allowedIn: 30 }, 'You can try again in 30 seconds.'],
    ])('shows the backend reason when %s', async (_, status, body, expected) => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      mockFetchWithCsrf.mockRejectedValueOnce(createFetchError(status, body));

      await expect(useAccountApi().resendVerificationCode(t)).resolves.toEqual({ message: expected, success: false });
    });
  });
});
