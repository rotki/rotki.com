<script setup lang="ts">
import type { DataTableColumn, DataTableSortColumn } from '@rotki/ui-library';
import { PaymentProvider, type Subscription as UserSubscription } from '@rotki/card-payment-common/schemas/subscription';
import { RuiButton, RuiDataTable, RuiSkeletonLoader } from '@rotki/ui-library/components';
import { useBreakpoint } from '@rotki/ui-library/composables';
import { get } from '@vueuse/shared';
import { storeToRefs } from 'pinia';
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import AccountSection from '~/components/account/home/AccountSection.vue';
import RefreshButton from '~/components/account/home/RefreshButton.vue';
import { getSubscriptionTableHeaders } from '~/components/account/home/subscription-table/config';
import SubscriptionActionsCell from '~/components/account/home/subscription-table/SubscriptionActionsCell.vue';
import SubscriptionStatusChip from '~/components/account/home/subscription-table/SubscriptionStatusChip.vue';
import SubscriptionDialogs from '~/components/account/home/SubscriptionDialogs.vue';
import { useSubscriptionActionFlow } from '~/composables/subscription/use-subscription-action-flow';
import { useSubscriptionDisplay } from '~/composables/subscription/use-subscription-display';
import { useSubscriptionPolling } from '~/composables/subscription/use-subscription-polling';
import { useUserSubscriptions } from '~/composables/subscription/use-user-subscriptions';
import { useAvailablePlans } from '~/composables/tiers/use-available-plans';
import { useAccountTable } from '~/composables/use-account-table';
import { useMainStore } from '~/store';
import { formatDate, isValidDate } from '~/utils/date';
import { orderColumns } from '~/utils/table';

const { folded = false } = defineProps<{
  /** Starts folded behind a Show button, for when no subscription has anything left to do. */
  folded?: boolean;
}>();

const { n, t } = useI18n({ useScope: 'global' });
const { isXlAndDown } = useBreakpoint();
const sort = ref<DataTableSortColumn<UserSubscription>>({
  column: 'createdDate',
  direction: 'desc',
});

const { availablePlans } = useAvailablePlans();

const { account } = storeToRefs(useMainStore());

// Composables
const { userSubscriptions, loading, initialLoading, refresh: refreshSubscriptions } = useUserSubscriptions();
const { getPlanDisplayName, actionsClasses } = useSubscriptionDisplay();

// Computed properties
const pending = computed<UserSubscription[]>(() =>
  get(userSubscriptions).filter(sub => sub.pending),
);

const renewableSubscriptions = computed<UserSubscription[]>(() =>
  get(userSubscriptions).filter(({ actions }) => actions.includes('renew')),
);

/**
 * The full table needs about 800 px, which the account column only has from 1280 px up.
 * Narrower, what can be done comes right after the plan and the rest scrolls sideways.
 */
const headers = computed<DataTableColumn<UserSubscription>[]>(() => {
  const columns = getSubscriptionTableHeaders(t);
  return get(isXlAndDown) ? orderColumns(columns, ['planName', 'actions', 'status']) : columns;
});

/**
 * An account with an active subscription has at least one row, so its first load shows a skeleton row
 * in the real table instead of the table's tall loading row.
 */
const showPlaceholderRows = computed<boolean>(() => get(initialLoading) && (get(account)?.hasActiveSubscription ?? false));

const placeholderRow: UserSubscription = {
  actions: [],
  createdDate: '',
  durationInMonths: 1,
  id: 'placeholder',
  isActive: true,
  isLegacy: false,
  isSoftCanceled: false,
  nextActionDate: '',
  nextBillingAmount: 0,
  paymentProvider: PaymentProvider.NONE,
  pending: false,
  planName: '',
  status: 'Active',
};

const tableRows = computed<UserSubscription[]>(() => (get(showPlaceholderRows) ? [placeholderRow] : get(userSubscriptions)));

const { modelPagination, tableProps } = useAccountTable(tableRows);

const expanded = ref<boolean>(false);
const showTable = computed<boolean>(() => !folded || get(expanded));

const {
  activeAction,
  cancelSubscription,
  cancelUpgrade,
  cryptoPaymentState,
  handleAction: handleSubscriptionAction,
  inProgress,
  modelActiveSubscription,
  operationState,
  operationType,
  resumeSubscription,
} = useSubscriptionActionFlow({
  renewableSubscriptions,
  onActionComplete: async () => {
    await refreshSubscriptions();
  },
});

// Polling setup
useSubscriptionPolling({
  intervalMs: 30000,
  pendingSubscriptions: pending,
  refreshCallback: refreshSubscriptions,
});
</script>

<template>
  <AccountSection
    :title="t('account.subscriptions.title')"
    :description="initialLoading ? undefined : showTable ? t('account.subscriptions.description') : t('account.subscriptions.past_hint', { count: userSubscriptions.length }, userSubscriptions.length)"
  >
    <template
      v-if="initialLoading"
      #description
    >
      <RuiSkeletonLoader class="inline-block align-middle h-3.5 w-56" />
    </template>
    <template #actions>
      <RefreshButton
        v-if="showTable"
        :loading="loading"
        @refresh="refreshSubscriptions()"
      />
      <RuiButton
        v-if="folded && userSubscriptions.length > 0"
        color="primary"
        variant="outlined"
        aria-controls="subscriptions-table"
        :aria-expanded="expanded"
        @click="expanded = !expanded"
      >
        {{ expanded ? t('actions.hide') : t('actions.show') }}
      </RuiButton>
    </template>

    <RuiDataTable
      v-if="showTable"
      id="subscriptions-table"
      v-model:pagination="modelPagination"
      v-bind="tableProps"
      v-model:sort="sort"
      :cols="headers"
      :rows="tableRows"
      :loading="loading && !showPlaceholderRows"
      :empty="{
        description: t('account.subscriptions.no_subscriptions_found'),
      }"
      row-attr="id"
    >
      <template #item.planName="{ row }">
        <RuiSkeletonLoader
          v-if="showPlaceholderRows"
          class="h-5 w-36"
        />
        <template v-else>
          {{ getPlanDisplayName(row) }}
        </template>
      </template>

      <template #item.createdDate="{ row }">
        <RuiSkeletonLoader
          v-if="showPlaceholderRows"
          class="h-5 w-24"
        />
        <template v-else>
          {{ formatDate(row.createdDate, 'MMM DD, YYYY') }}
        </template>
      </template>

      <template #item.nextActionDate="{ row }">
        <RuiSkeletonLoader
          v-if="showPlaceholderRows"
          class="h-5 w-24"
        />
        <span
          v-else
          :class="{ 'text-rui-text-secondary': !isValidDate(row.nextActionDate) }"
        >
          {{ formatDate(row.nextActionDate, 'MMM DD, YYYY') }}
        </span>
      </template>

      <template #item.nextBillingAmount="{ row }">
        <RuiSkeletonLoader
          v-if="showPlaceholderRows"
          class="ml-auto h-5 w-16"
        />
        <template v-else>
          {{ t('account.credit.balance_eur', { amount: n(row.nextBillingAmount, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) }) }}
        </template>
      </template>

      <template #item.status="{ row }">
        <RuiSkeletonLoader
          v-if="showPlaceholderRows"
          class="h-6 w-14"
          rounded="full"
        />
        <SubscriptionStatusChip
          v-else
          :subscription="row"
        />
      </template>

      <template #item.actions="{ row }">
        <RuiSkeletonLoader
          v-if="showPlaceholderRows"
          class="ml-auto h-5 w-28"
        />
        <SubscriptionActionsCell
          v-else
          :subscription="row"
          :actions-classes="actionsClasses"
          layout="row"
          :available-plans="availablePlans"
          :operation-state="operationState"
          :crypto-payment-state="cryptoPaymentState"
          @action="handleSubscriptionAction($event)"
        />
      </template>
    </RuiDataTable>

    <SubscriptionDialogs
      v-model="modelActiveSubscription"
      :active-action="activeAction"
      :in-progress="inProgress"
      :operation-type="operationType"
      @cancel-subscription="cancelSubscription($event)"
      @resume-subscription="resumeSubscription($event)"
      @cancel-upgrade="cancelUpgrade($event)"
    />
  </AccountSection>
</template>
