import type { Account } from '@rotki/card-payment-common/schemas/account';
import type { ApiResponse } from '@rotki/card-payment-common/schemas/api';
import type { LoginCredentials, LoginFailure } from '~/types/login';
import { PaymentMethod, PaymentProvider } from '@rotki/card-payment-common/schemas/subscription';
import { isSubPending, isSubRequestingUpgrade } from '@rotki/card-payment-common/utils/subscription';
import { isClient, StorageSerializers, useLocalStorage, useTimeoutFn } from '@vueuse/core';
import { get, set } from '@vueuse/shared';
import { acceptHMRUpdate, defineStore } from 'pinia';
import { computed, ref } from 'vue';
import { useAccountApi } from '~/composables/account/use-account-api';
import { useAuthApi } from '~/composables/account/use-auth-api';
import { useUserSubscriptions } from '~/composables/subscription/use-user-subscriptions';
import { useAccountRefresh } from '~/composables/use-app-events';
import { useAuthHintCookie, useEmailConfirmedCookie, useFetchWithCsrf } from '~/composables/use-fetch-with-csrf';
import { usePendingSubscriptionId } from '~/modules/checkout/composables/use-pending-subscription-id';
import { UserPayments } from '~/types/account';
import { isUnauthorizedError } from '~/utils/api-error-handling';
import { hasCardPaymentInHistory } from '~/utils/payments';
import { useLogger } from '~/utils/use-logger';

const SESSION_TIMEOUT = 3600000;

interface BraintreePaymentAvailabilityResponse {
  enabled: boolean;
}

export const useMainStore = defineStore('main', () => {
  const authenticated = ref<boolean>(false);
  const account = ref<Account>();
  const braintreePaymentEnabled = ref<boolean>(true);
  const canBuy = ref<boolean>(true);
  const hasCardPayment = ref<boolean>(false);
  /** Whether `hasCardPayment` has been worked out, so pages can hold space for card sections until it is. */
  const cardPaymentChecked = ref<boolean>(false);
  /**
   * The outcome of the last card payment check in this browser, so Billing can guess whether to hold
   * space for the card section while the check runs. Cleared on logout.
   */
  const lastHasCardPayment = useLocalStorage<boolean | undefined>('rotki.has-card-payment', undefined, { serializer: StorageSerializers.boolean });
  let braintreePaymentAvailabilityRequest: Promise<void> | undefined;
  /** The subscription and payment checks the last account load started; see `waitForAccountChecks`. */
  let accountChecks: Promise<void> | undefined;

  const logger = useLogger('store');
  const { fetchWithCsrf, setHooks } = useFetchWithCsrf();
  const authHintCookie = useAuthHintCookie();
  const emailConfirmedCookie = useEmailConfirmedCookie();
  const { pendingSubscriptionId, setPendingSubscriptionId, clearPendingSubscriptionId } = usePendingSubscriptionId();

  // API composables
  const accountApi = useAccountApi();
  const authApi = useAuthApi();
  const { userSubscriptions, refresh: refreshSubscriptions, reset: resetSubscriptions } = useUserSubscriptions();
  const { onRefresh } = useAccountRefresh();

  async function fetchBraintreePaymentAvailability(): Promise<void> {
    if (braintreePaymentAvailabilityRequest) {
      await braintreePaymentAvailabilityRequest;
      return;
    }

    braintreePaymentAvailabilityRequest = (async (): Promise<void> => {
      try {
        const response = await fetchWithCsrf<BraintreePaymentAvailabilityResponse>(
          '/webapi/2/braintree/payment/enabled',
          { method: 'GET' },
        );
        set(braintreePaymentEnabled, response.enabled);
      }
      catch (error) {
        logger.error('Failed to fetch Braintree payment availability:', error);
        set(braintreePaymentEnabled, true);
      }
    })();

    try {
      await braintreePaymentAvailabilityRequest;
    }
    finally {
      braintreePaymentAvailabilityRequest = undefined;
    }
  }

  const updateCanBuy = async (): Promise<void> => {
    const accountVal = get(account);

    if (!accountVal) {
      set(canBuy, true);
      clearPendingSubscriptionId();
      return;
    }

    try {
      const { hasActiveSubscription } = accountVal;

      if (!hasActiveSubscription) {
        set(canBuy, true);
        clearPendingSubscriptionId();
        return;
      }

      // Refresh subscriptions via useAsyncData (deduped with other consumers)
      await refreshSubscriptions();
      const subscriptions = get(userSubscriptions);
      if (subscriptions.length === 0) {
        set(canBuy, true);
        clearPendingSubscriptionId();
        return;
      }

      const renewableSubscriptions = subscriptions.filter(({ actions }) =>
        actions.includes('renew'),
      );

      const pendingSubscription = subscriptions.find(sub => isSubPending(sub) || isSubRequestingUpgrade(sub));

      set(canBuy, renewableSubscriptions.length > 0);
      setPendingSubscriptionId(pendingSubscription?.id);
    }
    catch (error) {
      if (!isUnauthorizedError(error)) {
        logger.error('Failed to update canBuy status:', error);
      }
      // Default to true on error to not block users
      set(canBuy, true);
      clearPendingSubscriptionId();
    }
  };

  /**
   * Checks the already-loaded subscriptions first. They are refreshed immediately
   * after a card purchase, so the flag flips without waiting on the payments-history
   * endpoint (which may lag right after checkout).
   */
  const fetchHasCardPayment = async (): Promise<void> => {
    const subs = get(userSubscriptions);
    const cardSub = subs.some(s =>
      s.paymentMethod === PaymentMethod.CARD
      || s.paymentProvider === PaymentProvider.BRAINTREE,
    );
    if (cardSub) {
      set(hasCardPayment, true);
      set(cardPaymentChecked, true);
      set(lastHasCardPayment, true);
      return;
    }

    try {
      const response = await fetchWithCsrf<ApiResponse<unknown>>(
        '/webapi/2/history/payments/',
        { method: 'GET' },
      );
      const payments = UserPayments.parse(response.result);
      set(hasCardPayment, hasCardPaymentInHistory(payments));
    }
    catch (error) {
      if (!isUnauthorizedError(error)) {
        logger.error('Failed to fetch payment history:', error);
      }
      set(hasCardPayment, false);
    }
    set(cardPaymentChecked, true);
    set(lastHasCardPayment, get(hasCardPayment));
  };

  /** `fetchHasCardPayment` reads the subscriptions `updateCanBuy` refreshes, so they run in order. */
  async function runAccountChecks(): Promise<void> {
    await updateCanBuy();
    await fetchHasCardPayment();
  }

  /**
   * Loads the account and starts the checks behind `canBuy` and `hasCardPayment` without waiting for them.
   * The app mounts once the account is known, so the account pages render (with their skeletons) while
   * subscriptions and payment history load. Code that reads those flags awaits `waitForAccountChecks` first.
   */
  const getAccount = async (): Promise<void> => {
    const accountData = await accountApi.getAccount();
    if (accountData) {
      set(authenticated, true);
      set(account, accountData);
      set(authHintCookie, '1');
      set(emailConfirmedCookie, accountData.emailConfirmed);
      accountChecks = runAccountChecks();
    }
  };

  /** Resolves once the checks the last account load started have settled; at once when none are running. */
  async function waitForAccountChecks(): Promise<void> {
    await accountChecks;
  }

  // Subscribe to account refresh events after getAccount is defined
  onRefresh(async () => {
    logger.debug('Handling account refresh event');
    try {
      await getAccount();
    }
    catch (error) {
      logger.error('Failed to refresh account:', error);
    }
  });

  /**
   * Drops the subscriptions list first: the one fetched on the login page is empty, and Overview would
   * show the upgrade card until the user's own list loads.
   */
  const login = async (credentials: LoginCredentials): Promise<LoginFailure | undefined> => {
    await resetSubscriptions();
    const failure = await authApi.login(credentials);
    if (!failure) {
      await getAccount();
    }
    else {
      set(authenticated, false);
    }
    return failure;
  };

  const { start: startCountdown, stop: stopCountdown } = useTimeoutFn(
    async () => {
      logger.debug('session expired, logging out');
      await logout();
    },
    SESSION_TIMEOUT,
  );

  async function logout(callApi = false): Promise<void> {
    stopCountdown();
    if (callApi) {
      await authApi.logout();
    }
    set(authenticated, false);
    set(account, undefined);
    set(authHintCookie, undefined);
    set(emailConfirmedCookie, undefined);
    set(canBuy, true); // Reset to default
    set(hasCardPayment, false);
    set(cardPaymentChecked, false);
    accountChecks = undefined;
    set(lastHasCardPayment, undefined);
    await resetSubscriptions();
    clearPendingSubscriptionId();
  }

  const refreshSession = () => {
    if (!isClient)
      return;

    stopCountdown();
    startCountdown();
  };

  setHooks({
    logout,
    refresh: refreshSession,
  });

  return {
    account,
    authenticated,
    braintreePaymentEnabled: computed<boolean>(() => get(braintreePaymentEnabled)),
    canBuy: computed<boolean>(() => get(canBuy)),
    fetchBraintreePaymentAvailability,
    getAccount,
    cardPaymentChecked: computed<boolean>(() => get(cardPaymentChecked)),
    hasCardPayment: computed<boolean>(() => get(hasCardPayment)),
    /**
     * Whether the card section is likely to show: the check's answer once known, else the last one in
     * this browser, else whether the account has an active subscription (an account that never paid has no card section).
     */
    hasCardPaymentLikely: computed<boolean>(() => {
      if (get(cardPaymentChecked))
        return get(hasCardPayment);
      return get(lastHasCardPayment) ?? get(account)?.hasActiveSubscription ?? false;
    }),
    login,
    logout,
    pendingSubscriptionId: computed<string | null | undefined>(() => get(pendingSubscriptionId)),
    refreshSession,
    waitForAccountChecks,
  };
});

if (import.meta.hot)
  import.meta.hot.accept(acceptHMRUpdate(useMainStore, import.meta.hot));
