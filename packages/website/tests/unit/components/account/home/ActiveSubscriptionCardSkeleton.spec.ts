import type { PremiumTierInfo, PremiumTiersInfo } from '~/types/tiers';
import { mountSuspended } from '@nuxt/test-utils/runtime';
import { describe, expect, it, vi } from 'vitest';
import { ref } from 'vue';
import ActiveSubscriptionCardSkeleton from '~/components/account/home/ActiveSubscriptionCardSkeleton.vue';
import PlanLimitsList from '~/components/account/home/PlanLimitsList.vue';

const tiersInformation = ref<PremiumTiersInfo>([]);

vi.mock('~/composables/tiers/use-premium-tiers-info', () => ({
  usePremiumTiersInfo: () => ({ execute: vi.fn(), pending: ref<boolean>(false), tiersInformation }),
}));

function tier(name: string, labels: string[]): PremiumTierInfo {
  return {
    description: labels.map(label => ({ label, value: true })),
    limits: {},
    monthlyPlan: { id: 1, price: '10.00' },
    name,
    yearlyPlan: { id: 2, price: '100.00' },
  };
}

describe('active subscription card skeleton', () => {
  it('sizes the limits from the plan whose first four limits have the most text', async () => {
    const short = tier('Short', ['A', 'B', 'C', 'D', 'A much longer fifth limit that is hidden behind Show more']);
    const long = tier('Long', ['Support independent, local-first software', 'B', 'C', 'D']);
    tiersInformation.value = [short, long];

    const wrapper = await mountSuspended(ActiveSubscriptionCardSkeleton);
    const list = wrapper.getComponent(PlanLimitsList);

    expect(list.props('loading')).toBe(true);
    expect(list.props('limits')).toEqual(long.description);
  });

  it('falls back to fixed bars without plan details', async () => {
    tiersInformation.value = [];

    const wrapper = await mountSuspended(ActiveSubscriptionCardSkeleton);

    expect(wrapper.findComponent(PlanLimitsList).exists()).toBe(false);
  });
});
