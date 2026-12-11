import type { CryptoPayment as CryptoPaymentData } from '~/types';
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime';
import { flushPromises } from '@vue/test-utils';
import { get, set } from '@vueuse/shared';
import { err, ok, type Result } from 'plainfp/result';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick, ref } from 'vue';
import CryptoPayment from '~/modules/checkout/components/crypto/CryptoPayment.vue';
import { type PaymentFailure, rejected } from '~/modules/checkout/utils/payment-failure';

interface CheckoutError {
  title: string;
  message: string;
}

const SELECTED_PLAN = { planId: 1, months: 1, priceInEur: '10', price: '10' };

/**
 * Shared, reactive mock state so setError/clearError mutate the error ref the
 * component renders, which is what the redirect logic inspects. It lives in
 * vi.hoisted so it exists before the hoisted vi.mock factories run.
 */
const {
  error,
  paymentData,
  checkoutLoading,
  ensureInitialized,
  createPayment,
  cancelPayment,
  setError,
  clearError,
  setLoading,
  navigateTo,
  checkoutSwitchPlan,
  flowSwitchPlan,
} = await vi.hoisted(async () => {
  const { ref } = await import('vue');
  const { set } = await import('@vueuse/shared');
  const error = ref<CheckoutError>();
  const checkoutLoading = ref<boolean>(false);
  return {
    error,
    paymentData: ref<unknown>(),
    checkoutLoading,
    ensureInitialized: vi.fn<() => Promise<boolean>>(),
    createPayment: vi.fn<() => Promise<Result<CryptoPaymentData, PaymentFailure>>>(),
    cancelPayment: vi.fn<() => Promise<Result<void, PaymentFailure>>>(),
    setError: vi.fn((title: string, message: string) => {
      set(error, { title, message });
    }),
    clearError: vi.fn(() => {
      set(error, undefined);
    }),
    setLoading: vi.fn((value: boolean) => {
      set(checkoutLoading, value);
    }),
    navigateTo: vi.fn(),
    checkoutSwitchPlan: vi.fn<(plan: unknown) => Promise<boolean>>(),
    flowSwitchPlan: vi.fn<(params: unknown) => Promise<Result<CryptoPaymentData, PaymentFailure>>>(),
  };
});

mockNuxtImport('navigateTo', () => navigateTo);

vi.mock('~/modules/checkout/composables/use-checkout', () => ({
  useCheckout: () => ({
    loading: checkoutLoading,
    error,
    selectedPlan: ref(SELECTED_PLAN),
    breakdown: ref(undefined),
    upgradeSubId: ref(undefined),
    subscriptionId: ref(undefined),
    currency: ref('ETH'),
    modelDiscountCode: ref(''),
    validDiscountCode: ref(undefined),
    planSwitchLoading: ref(false),
    planId: ref(1),
    clearError,
    setError,
    setLoading,
    applyDiscount: vi.fn(),
    ensureInitialized,
    switchPlan: checkoutSwitchPlan,
  }),
}));

vi.mock('~/modules/checkout/composables/use-crypto-payment-flow', () => ({
  useCryptoPaymentFlow: () => ({
    paymentData,
    loading: ref(false),
    createPayment,
    switchPlan: flowSwitchPlan,
    cancelPayment,
    markTransactionStarted: vi.fn(),
    reset: vi.fn(),
  }),
}));

async function mountComponent() {
  return mountSuspended(CryptoPayment, {
    global: {
      stubs: {
        CheckoutLoadingOverlay: true,
        CryptoSendPage: true,
        CryptoSendPageSkeleton: true,
        CryptoPaymentActions: true,
      },
    },
  });
}

describe('cryptoPayment.vue', () => {
  beforeEach(() => {
    set(error, undefined);
    set(paymentData, undefined);
    set(checkoutLoading, false);
    navigateTo.mockClear();
    setError.mockClear();
    clearError.mockClear();
    setLoading.mockClear();
    ensureInitialized.mockReset();
    createPayment.mockReset();
    cancelPayment.mockReset();
    checkoutSwitchPlan.mockReset();
    flowSwitchPlan.mockReset();
  });

  it('keeps the user on the page and shows the error when the crypto payment API returns 400', async () => {
    ensureInitialized.mockResolvedValue(true);
    // Mirrors a 400 from /webapi/2/crypto/payments surfaced through the flow.
    createPayment.mockResolvedValue(err(rejected('Invalid plan')));

    await mountComponent();

    expect(setError).toHaveBeenCalled();
    expect(get(error)?.message).toBe('Invalid plan');
    // Redirecting to /products would wipe the error before the user could read it
    expect(navigateTo).not.toHaveBeenCalled();
  });

  it('redirects to products when initialization fails with no error to show (e.g. plans failed to load)', async () => {
    ensureInitialized.mockResolvedValue(false);

    await mountComponent();

    expect(get(error)).toBeUndefined();
    expect(navigateTo).toHaveBeenCalledWith('/products');
  });

  it('shows only the skeleton while the payment is first created', async () => {
    ensureInitialized.mockResolvedValue(true);
    let finish: (value: Result<CryptoPaymentData, PaymentFailure>) => void = () => {};
    createPayment.mockReturnValue(new Promise((resolve) => {
      finish = resolve;
    }));

    const wrapper = await mountComponent();

    expect(get(checkoutLoading)).toBe(true);
    expect(wrapper.findComponent({ name: 'CryptoSendPageSkeleton' }).exists()).toBe(true);
    expect(wrapper.findComponent({ name: 'CryptoPaymentActions' }).exists()).toBe(false);
    expect(wrapper.findComponent({ name: 'CheckoutLoadingOverlay' }).props('loading')).toBe(false);

    finish(err(rejected('Invalid plan')));
  });

  it('covers a cancel from the error screen with the overlay, not the skeleton', async () => {
    ensureInitialized.mockResolvedValue(true);
    createPayment.mockResolvedValue(err(rejected('Invalid plan')));
    let finish: (value: Result<void, PaymentFailure>) => void = () => {};
    cancelPayment.mockReturnValue(new Promise((resolve) => {
      finish = resolve;
    }));

    const wrapper = await mountComponent();
    const actions = wrapper.findComponent({ name: 'CryptoPaymentActions' });
    actions.vm.$emit('back');
    await nextTick();

    expect(get(checkoutLoading)).toBe(true);
    expect(wrapper.findComponent({ name: 'CryptoSendPageSkeleton' }).exists()).toBe(false);
    expect(wrapper.findComponent({ name: 'CheckoutLoadingOverlay' }).props('loading')).toBe(true);

    finish(err(rejected('Cancel failed')));
  });

  describe('changing the plan on the send page', () => {
    const PENDING: CryptoPaymentData = {
      chainName: 'ethereum',
      cryptoAddress: '0xold',
      cryptocurrency: 'ETH',
      durationInMonths: 1,
      finalPriceInCrypto: 0.01,
      finalPriceInEur: 25,
      firstPayment: true,
      hoursForPayment: 24,
      months: 1,
      numberOfMonths: 1,
      startDate: null,
      subscriptionId: 'sub-1',
      transactionStarted: false,
      vat: 0,
    };
    const NEW_PLAN = { planId: 6, months: 1, priceInEur: '9', price: '9' };

    async function mountWithPendingPayment() {
      ensureInitialized.mockResolvedValue(true);
      createPayment.mockResolvedValue(ok(PENDING));
      set(paymentData, PENDING);
      return mountComponent();
    }

    it('keeps the route and summary on the pending plan when the backend refuses the switch', async () => {
      const message = 'You have changed your crypto payment too many times. Please pay the current request or try again in an hour.';
      flowSwitchPlan.mockResolvedValue(err(rejected(message)));

      const wrapper = await mountWithPendingPayment();
      wrapper.findComponent({ name: 'CryptoSendPage' }).vm.$emit('plan-change', NEW_PLAN);
      await flushPromises();

      expect(flowSwitchPlan).toHaveBeenCalledWith(expect.objectContaining({ planId: 6 }));
      expect(checkoutSwitchPlan).not.toHaveBeenCalled();
      expect(get(error)).toEqual({ title: 'Plan not changed', message });
    });

    it('moves the route and summary to the new plan once the new request exists', async () => {
      flowSwitchPlan.mockResolvedValue(ok(PENDING));
      checkoutSwitchPlan.mockResolvedValue(true);

      const wrapper = await mountWithPendingPayment();
      wrapper.findComponent({ name: 'CryptoSendPage' }).vm.$emit('plan-change', NEW_PLAN);
      await flushPromises();

      expect(checkoutSwitchPlan).toHaveBeenCalledWith(NEW_PLAN);
      expect(get(error)).toBeUndefined();
    });
  });
});
