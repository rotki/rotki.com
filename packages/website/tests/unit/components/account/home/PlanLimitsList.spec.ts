import type { PremiumTierInfoDescription } from '~/types/tiers';
import { mountSuspended } from '@nuxt/test-utils/runtime';
import { describe, expect, it } from 'vitest';
import PlanLimitsList from '~/components/account/home/PlanLimitsList.vue';

const limits: PremiumTierInfoDescription[] = [
  { label: 'Historical events limit', value: 100000 },
  { label: 'Encrypted data backups', value: 'Store up to 600MB' },
  { label: 'Graphs', value: true },
  { label: 'Staking analytics', value: false },
  { label: 'Device limit', value: 4 },
];

async function mountLimits(list: PremiumTierInfoDescription[]) {
  return mountSuspended(PlanLimitsList, { props: { limits: list } });
}

function values(wrapper: Awaited<ReturnType<typeof mountLimits>>): string[] {
  return wrapper.findAll('dd').map(value => value.text());
}

describe('plan limits list', () => {
  it('formats numbers, texts and yes or no limits', async () => {
    const wrapper = await mountLimits(limits.slice(0, 4));

    expect(values(wrapper)).toEqual(['100,000', 'Store up to 600MB', 'Included', 'Not included']);
    expect(wrapper.find('button').exists()).toBe(false);
  });

  it('shows four limits until asked for the rest', async () => {
    const wrapper = await mountLimits(limits);
    expect(values(wrapper)).toHaveLength(4);

    const toggle = wrapper.get('button');
    expect(toggle.text()).toBe('Show more');
    await toggle.trigger('click');
    expect(values(wrapper)).toHaveLength(5);
    expect(toggle.text()).toBe('Show less');

    await toggle.trigger('click');
    expect(values(wrapper)).toHaveLength(4);
  });

  it('renders nothing for a plan without limits', async () => {
    const wrapper = await mountLimits([]);
    expect(wrapper.find('dl').exists()).toBe(false);
  });
});

describe('plan limits list while loading', () => {
  it('keeps the text for its size but hides the list and its toggle from users', async () => {
    const wrapper = await mountSuspended(PlanLimitsList, { props: { limits, loading: true } });

    expect(wrapper.find('div').attributes('aria-hidden')).toBe('true');
    expect(values(wrapper)).toEqual(['100,000', 'Store up to 600MB', 'Included', 'Not included']);
    expect(wrapper.find('dd .text-transparent').exists()).toBe(true);
    expect(wrapper.get('button').attributes('disabled')).toBeDefined();
  });

  it('draws a round skeleton in place of the yes or no icon', async () => {
    const wrapper = await mountSuspended(PlanLimitsList, { props: { limits: [{ label: 'Graphs', value: true }], loading: true } });

    expect(wrapper.find('dd svg').exists()).toBe(false);
    expect(wrapper.find('dd .rounded-full').exists()).toBe(true);
  });

  it('shows the text normally once loaded', async () => {
    const wrapper = await mountLimits(limits);

    expect(wrapper.find('div').attributes('aria-hidden')).toBeUndefined();
    expect(wrapper.find('.text-transparent').exists()).toBe(false);
  });
});
