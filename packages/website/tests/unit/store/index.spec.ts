import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ref } from 'vue';
import { useMainStore } from '~/store';
import { createAccount } from '../components/account/home/account-fixture';

const { fetchWithCsrf, getAccount, login, resetSubscriptions } = vi.hoisted(() => ({
  fetchWithCsrf: vi.fn(),
  getAccount: vi.fn(),
  login: vi.fn(),
  resetSubscriptions: vi.fn(),
}));

vi.mock('~/composables/account/use-account-api', () => ({
  useAccountApi: () => ({ getAccount }),
}));

vi.mock('~/composables/account/use-auth-api', () => ({
  useAuthApi: () => ({ login, logout: vi.fn() }),
}));

vi.mock('~/composables/subscription/use-user-subscriptions', () => ({
  useUserSubscriptions: () => ({
    refresh: vi.fn(),
    reset: resetSubscriptions,
    userSubscriptions: ref([]),
  }),
}));

vi.mock('~/composables/use-app-events', () => ({
  useAccountRefresh: () => ({ onRefresh: vi.fn() }),
}));

vi.mock('~/composables/use-fetch-with-csrf', () => ({
  useAuthHintCookie: () => ref<string>(),
  useEmailConfirmedCookie: () => ref<boolean>(),
  useFetchWithCsrf: () => ({ fetchWithCsrf, setHooks: vi.fn() }),
}));

vi.mock('~/modules/checkout/composables/use-pending-subscription-id', () => ({
  usePendingSubscriptionId: () => ({
    clearPendingSubscriptionId: vi.fn(),
    pendingSubscriptionId: ref<string>(),
    setPendingSubscriptionId: vi.fn(),
  }),
}));

vi.mock('~/utils/use-logger', () => ({
  useLogger: () => ({ debug: vi.fn(), error: vi.fn() }),
}));

describe('main store Braintree payment availability', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    fetchWithCsrf.mockReset();
  });

  it('updates availability from the Braintree endpoint', async () => {
    fetchWithCsrf.mockResolvedValue({ enabled: false });
    const store = useMainStore();

    await store.fetchBraintreePaymentAvailability();

    expect(fetchWithCsrf).toHaveBeenCalledWith(
      '/webapi/2/braintree/payment/enabled',
      { method: 'GET' },
    );
    expect(store.braintreePaymentEnabled).toBe(false);
  });

  it('fails open when availability cannot be refreshed', async () => {
    fetchWithCsrf
      .mockResolvedValueOnce({ enabled: false })
      .mockRejectedValueOnce(new Error('unavailable'));
    const store = useMainStore();

    await store.fetchBraintreePaymentAvailability();
    await store.fetchBraintreePaymentAvailability();

    expect(store.braintreePaymentEnabled).toBe(true);
  });

  it('deduplicates simultaneous availability requests', async () => {
    fetchWithCsrf.mockResolvedValue({ enabled: true });
    const store = useMainStore();

    await Promise.all([
      store.fetchBraintreePaymentAvailability(),
      store.fetchBraintreePaymentAvailability(),
    ]);

    expect(fetchWithCsrf).toHaveBeenCalledOnce();
  });
});

describe('main store card payment check', () => {
  /** A history entry as `fetchWithCsrf` hands it over, keys already camelCase. */
  function payment(paidUsing: string) {
    return {
      durationInMonths: 1,
      eurAmount: 25,
      identifier: paidUsing,
      legacy: false,
      paidAt: '2026-10-01T10:00:00Z',
      paidUsing,
      plan: 'basic',
    };
  }

  beforeEach(() => {
    setActivePinia(createPinia());
    fetchWithCsrf.mockReset();
    getAccount.mockResolvedValue(createAccount({ hasActiveSubscription: false }));
  });

  it('is not checked before the account loads', () => {
    expect(useMainStore().cardPaymentChecked).toBe(false);
  });

  it('finds a card payment in the history and marks the check done', async () => {
    fetchWithCsrf.mockResolvedValue({ result: [payment('PAYPAL'), payment('CREDIT_CARD')] });
    const store = useMainStore();

    await store.getAccount();
    await store.waitForAccountChecks();

    expect(fetchWithCsrf).toHaveBeenCalledWith('/webapi/2/history/payments/', { method: 'GET' });
    expect(store.hasCardPayment).toBe(true);
    expect(store.cardPaymentChecked).toBe(true);
  });

  it('marks the check done when the history cannot be read', async () => {
    fetchWithCsrf.mockRejectedValue(new Error('unavailable'));
    const store = useMainStore();

    await store.getAccount();
    await store.waitForAccountChecks();

    expect(store.hasCardPayment).toBe(false);
    expect(store.cardPaymentChecked).toBe(true);
  });

  it('starts over on logout', async () => {
    fetchWithCsrf.mockResolvedValue({ result: [payment('CREDIT_CARD')] });
    const store = useMainStore();
    await store.getAccount();
    await store.waitForAccountChecks();

    await store.logout();

    expect(store.hasCardPayment).toBe(false);
    expect(store.cardPaymentChecked).toBe(false);
  });

  it('loads the account without waiting for the payment history', async () => {
    let answer!: (value: unknown) => void;
    fetchWithCsrf.mockReturnValue(new Promise((resolve) => {
      answer = resolve;
    }));
    const store = useMainStore();

    await store.getAccount();

    expect(store.authenticated).toBe(true);
    expect(store.cardPaymentChecked).toBe(false);

    answer({ result: [payment('CREDIT_CARD')] });
    await store.waitForAccountChecks();

    expect(store.hasCardPayment).toBe(true);
    expect(store.cardPaymentChecked).toBe(true);
  });
});

describe('main store card payment guess', () => {
  beforeEach(() => {
    localStorage.clear();
    setActivePinia(createPinia());
    fetchWithCsrf.mockReset();
  });

  it('guesses from the active subscription before the first check', async () => {
    fetchWithCsrf.mockReturnValue(new Promise(() => {}));
    getAccount.mockResolvedValue(createAccount({ hasActiveSubscription: true }));
    const store = useMainStore();

    await store.getAccount();

    expect(store.cardPaymentChecked).toBe(false);
    expect(store.hasCardPaymentLikely).toBe(true);
  });

  it('remembers the last answer for the next visit', async () => {
    fetchWithCsrf.mockResolvedValue({ result: [] });
    getAccount.mockResolvedValue(createAccount({ hasActiveSubscription: true }));
    await useMainStore().getAccount();
    await useMainStore().waitForAccountChecks();

    setActivePinia(createPinia());
    fetchWithCsrf.mockReturnValue(new Promise(() => {}));
    const store = useMainStore();
    await store.getAccount();

    expect(store.cardPaymentChecked).toBe(false);
    expect(store.hasCardPaymentLikely).toBe(false);
  });

  it('forgets the last answer on logout', async () => {
    fetchWithCsrf.mockResolvedValue({ result: [] });
    getAccount.mockResolvedValue(createAccount({ hasActiveSubscription: true }));
    const store = useMainStore();
    await store.getAccount();
    await store.waitForAccountChecks();

    await store.logout();
    fetchWithCsrf.mockReturnValue(new Promise(() => {}));
    await store.getAccount();

    expect(store.hasCardPaymentLikely).toBe(true);
  });
});

describe('main store subscriptions on login and logout', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    getAccount.mockReset();
    login.mockReset();
    resetSubscriptions.mockReset();
  });

  it('drops the signed-out subscriptions list before loading the account', async () => {
    login.mockResolvedValue(undefined);
    getAccount.mockImplementation(async () => {
      expect(resetSubscriptions).toHaveBeenCalledOnce();
      return createAccount();
    });
    const store = useMainStore();

    await store.login({ password: 'test', username: 'test' });

    expect(getAccount).toHaveBeenCalledOnce();
  });

  it('drops the subscriptions list on logout', async () => {
    const store = useMainStore();

    await store.logout();

    expect(resetSubscriptions).toHaveBeenCalledOnce();
  });
});
