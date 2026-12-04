import type { Account } from '@rotki/card-payment-common/schemas/account';
import type { VueWrapper } from '@vue/test-utils';
import type { UserDevice, UserPayment } from '~/types/account';
import { mountSuspended } from '@nuxt/test-utils/runtime';
import { RuiSkeletonLoader } from '@rotki/ui-library/components';
import { describe, expect, it, vi } from 'vitest';
import { reactive, ref } from 'vue';
import PaymentsTable from '~/components/account/home/PaymentsTable.vue';
import UserDevicesTable from '~/components/account/home/UserDevicesTable.vue';
import { createAccount } from './account-fixture';

/** What the mocked store and data composables return; each mount sets them. */
const state = vi.hoisted(() => {
  const holder: { store?: object; devices?: object; payments?: object } = {};
  return holder;
});

vi.mock('~/store', () => ({
  useMainStore: () => state.store,
}));

vi.mock('~/composables/account/use-user-devices', () => ({
  useUserDevices: () => state.devices,
}));

vi.mock('~/composables/account/use-user-payments', () => ({
  useUserPayments: () => state.payments,
}));

const device: UserDevice = {
  createdAt: '2026-10-01T10:00:00Z',
  id: 7,
  label: 'Work laptop',
  lastSeenAt: '2026-11-30T10:00:00Z',
  platform: 'linux',
  uniqueId: 'abc',
  user: 'alice',
};

const payment: UserPayment = {
  durationInMonths: 1,
  eurAmount: 25,
  identifier: 'pay-1',
  isRefund: false,
  isUpgrade: false,
  legacy: false,
  paidAt: '2026-10-01T10:00:00Z',
  paidUsing: 'CREDIT_CARD',
  plan: 'basic',
  referralCreditAppliedEur: 0,
};

function setAccount(account: Account): void {
  state.store = reactive({ account: ref<Account>(account) });
}

function bodyRows(wrapper: VueWrapper): number {
  return wrapper.findAll('tbody tr').length;
}

function skeletons(wrapper: VueWrapper): number {
  return wrapper.findAllComponents(RuiSkeletonLoader).length;
}

describe('devices table while loading', () => {
  async function mountDevices(account: Account, loading: boolean, devices: UserDevice[] = []): Promise<VueWrapper> {
    setAccount(account);
    state.devices = {
      deleteDevice: vi.fn(),
      loading: ref<boolean>(loading),
      refresh: vi.fn(),
      renameDevice: vi.fn(),
      userDevices: ref<UserDevice[]>(devices),
    };
    return mountSuspended(UserDevicesTable);
  }

  it('shows two skeleton rows in the table for a premium account', async () => {
    const wrapper = await mountDevices(createAccount({ canUsePremium: true }), true);

    expect(bodyRows(wrapper)).toBe(2);
    expect(skeletons(wrapper)).toBeGreaterThan(0);
  });

  it('keeps the table loading row for an account without premium', async () => {
    const wrapper = await mountDevices(createAccount({ canUsePremium: false }), true);

    expect(skeletons(wrapper)).toBe(0);
  });

  it('shows the devices once they load', async () => {
    const wrapper = await mountDevices(createAccount({ canUsePremium: true }), false, [device]);

    expect(bodyRows(wrapper)).toBe(1);
    expect(skeletons(wrapper)).toBe(0);
    expect(wrapper.text()).toContain('Work laptop');
  });
});

describe('payments table while loading', () => {
  async function mountPayments(account: Account, loading: boolean, payments: UserPayment[] = []): Promise<VueWrapper> {
    setAccount(account);
    state.payments = {
      loading: ref<boolean>(loading),
      refresh: vi.fn(),
      userPayments: ref<UserPayment[]>(payments),
    };
    return mountSuspended(PaymentsTable, { props: { pending: [] } });
  }

  it('shows a skeleton row in the table for a subscriber', async () => {
    const wrapper = await mountPayments(createAccount({ hasActiveSubscription: true }), true);

    expect(bodyRows(wrapper)).toBe(1);
    expect(skeletons(wrapper)).toBeGreaterThan(0);
  });

  it('keeps the table loading row for an account without a subscription', async () => {
    const wrapper = await mountPayments(createAccount({ hasActiveSubscription: false }), true);

    expect(skeletons(wrapper)).toBe(0);
  });

  it('shows the payments once they load', async () => {
    const wrapper = await mountPayments(createAccount({ hasActiveSubscription: true }), false, [payment]);

    expect(bodyRows(wrapper)).toBe(1);
    expect(skeletons(wrapper)).toBe(0);
  });
});
