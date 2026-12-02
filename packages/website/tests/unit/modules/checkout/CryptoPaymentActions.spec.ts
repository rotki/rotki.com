import { mountSuspended } from '@nuxt/test-utils/runtime';
import { describe, expect, it } from 'vitest';
import CryptoPaymentActions from '~/modules/checkout/components/crypto/CryptoPaymentActions.vue';

describe('cryptoPaymentActions.vue', () => {
  it('shows the send page skeleton, not a spinner, while loading', async () => {
    const wrapper = await mountSuspended(CryptoPaymentActions, { props: { loading: true } });

    const skeleton = wrapper.find('[data-testid="crypto-payment-loading"]');
    expect(skeleton.exists()).toBe(true);
    expect(skeleton.attributes('aria-busy')).toBe('true');
    expect(wrapper.find('[data-testid="payment-page"]').exists()).toBe(true);
    expect(wrapper.find('[role="progressbar"]').exists()).toBe(false);
  });

  it('shows the error with a way back once loading is over', async () => {
    const wrapper = await mountSuspended(CryptoPaymentActions, { props: { loading: false, error: 'Invalid plan' } });

    expect(wrapper.find('[data-testid="crypto-payment-loading"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="crypto-payment-error"]').text()).toBe('Invalid plan');
  });
});
