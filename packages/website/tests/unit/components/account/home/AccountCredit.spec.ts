import type { VueWrapper } from '@vue/test-utils';
import type { CreditEntry } from '~/types/account';
import { mountSuspended } from '@nuxt/test-utils/runtime';
import { RuiSkeletonLoader } from '@rotki/ui-library/components';
import { describe, expect, it } from 'vitest';
import AccountCredit from '~/components/account/home/AccountCredit.vue';

const entry: CreditEntry = {
  amountEur: '10.00',
  balanceAfterEur: '10.00',
  createdAt: '2026-11-01T10:00:00Z',
  entryType: 'referral',
  notes: '',
};

async function mountCredit(props: { history?: CreditEntry[]; initialLoading?: boolean; loadFailed?: boolean } = {}): Promise<VueWrapper> {
  return mountSuspended(AccountCredit, {
    props: { balance: '10.00', history: [], initialLoading: false, ...props },
  });
}

describe('account credit', () => {
  it('shows the disclaimer with skeletons while loading', async () => {
    const wrapper = await mountCredit({ initialLoading: true });

    expect(wrapper.findAllComponents(RuiSkeletonLoader)).toHaveLength(2);
    expect(wrapper.text()).toContain('cannot be redeemed for cash');
    expect(wrapper.find('[data-testid="credit-load-failed"]').exists()).toBe(false);
  });

  it('shows the balance and offers the history once loaded', async () => {
    const wrapper = await mountCredit({ history: [entry] });

    expect(wrapper.findAllComponents(RuiSkeletonLoader)).toHaveLength(0);
    expect(wrapper.text()).toContain('10.00');
    expect(wrapper.findAll('button').map(button => button.text())).toContain('Credit history');
    expect(wrapper.text()).not.toContain('No credit history yet');
  });

  it('says there is no history yet when it is empty', async () => {
    const wrapper = await mountCredit();

    expect(wrapper.findAll('button')).toHaveLength(0);
    expect(wrapper.text()).toContain('No credit history yet');
  });

  it('says the balance could not be loaded only after loading', async () => {
    const loading = await mountCredit({ initialLoading: true, loadFailed: true });
    expect(loading.find('[data-testid="credit-load-failed"]').exists()).toBe(false);

    const failed = await mountCredit({ loadFailed: true });
    expect(failed.find('[data-testid="credit-load-failed"]').exists()).toBe(true);
  });
});
