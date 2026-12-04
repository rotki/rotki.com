<script setup lang="ts">
import type { Subscription as UserSubscription } from '@rotki/card-payment-common/schemas/subscription';
import type {
  DataTableColumn,
  DataTableSortColumn,
} from '@rotki/ui-library';
import type { UserPayment } from '~/types/account';
import { RuiChip, RuiDataTable, RuiSkeletonLoader } from '@rotki/ui-library/components';
import { useBreakpoint } from '@rotki/ui-library/composables';
import { get } from '@vueuse/shared';
import { storeToRefs } from 'pinia';
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import AccountSection from '~/components/account/home/AccountSection.vue';
import PaymentAmountCell from '~/components/account/home/PaymentAmountCell.vue';
import RefreshButton from '~/components/account/home/RefreshButton.vue';
import ButtonLink from '~/components/common/ButtonLink.vue';
import { useUserPayments } from '~/composables/account/use-user-payments';
import { useAccountTable } from '~/composables/use-account-table';
import { useMainStore } from '~/store';
import { formatDate } from '~/utils/date';
import { invoiceUrl, paymentMethodLabel } from '~/utils/payments';
import { getPlanNameFor } from '~/utils/plans';
import { orderColumns } from '~/utils/table';
import { toTitleCase } from '~/utils/text';

const { pending } = defineProps<{
  pending: UserSubscription[];
}>();

const { t } = useI18n({ useScope: 'global' });
const { isXlAndDown } = useBreakpoint();

/** A payment with its method as shown, so the column sorts the way it reads. */
type PaymentRow = UserPayment & { method: string };

const sort = ref<DataTableSortColumn<PaymentRow>>({
  column: 'paidAt',
  direction: 'desc',
});

const { account } = storeToRefs(useMainStore());
const { userPayments, loading, refresh } = useUserPayments();

const columns: DataTableColumn<PaymentRow>[] = [{
  label: t('account.payments.headers.paid_at'),
  key: 'paidAt',
  cellClass: 'whitespace-nowrap',
  sortable: true,
}, {
  label: t('common.plan'),
  key: 'plan',
  cellClass: 'font-medium',
  sortable: true,
}, {
  label: t('account.payments.headers.method'),
  key: 'method',
  sortable: true,
}, {
  label: t('account.payments.headers.paid_amount'),
  key: 'eurAmount',
  sortable: true,
  align: 'end',
}, {
  label: t('common.status'),
  key: 'isRefund',
  sortable: true,
}, {
  label: t('account.payments.headers.invoice'),
  key: 'actions',
  align: 'end',
}];

/**
 * The full table needs about 720 px, which the account column only has from 1280 px up.
 * Narrower, the amount and the invoice come right after the date and the rest scrolls sideways.
 */
const headers = computed<DataTableColumn<PaymentRow>[]>(() =>
  get(isXlAndDown) ? orderColumns(columns, ['paidAt', 'eurAmount', 'actions']) : columns,
);

const rows = computed<PaymentRow[]>(() => get(userPayments).map(payment => ({
  ...payment,
  method: paymentMethodLabel(t, payment),
})));

/**
 * A subscriber has paid at least once, so their first load shows a skeleton row in the real table
 * instead of the table's tall loading row. Other accounts keep the loading row.
 */
const showPlaceholderRows = computed<boolean>(() => get(loading) && get(userPayments).length === 0 && (get(account)?.hasActiveSubscription ?? false));

const placeholderRow: PaymentRow = {
  durationInMonths: 1,
  eurAmount: 0,
  identifier: 'placeholder',
  isRefund: false,
  isUpgrade: false,
  legacy: false,
  method: '',
  paidAt: '',
  paidUsing: '',
  plan: '',
  referralCreditAppliedEur: 0,
};

const tableRows = computed<PaymentRow[]>(() => (get(showPlaceholderRows) ? [placeholderRow] : get(rows)));

const { modelPagination, tableProps } = useAccountTable(tableRows);

watch(() => pending, (pendingIs, pendingWas) => {
  if (pendingIs.length === 0 && pendingWas.length > 0) {
    refresh();
  }
});
</script>

<template>
  <AccountSection
    :title="t('account.payments.title')"
    :description="t('account.payments.description')"
  >
    <template #actions>
      <RefreshButton
        :loading="loading"
        @refresh="refresh()"
      />
    </template>
    <RuiDataTable
      v-model:pagination="modelPagination"
      v-bind="tableProps"
      v-model:sort="sort"
      :cols="headers"
      :loading="loading && !showPlaceholderRows"
      :empty="{ description: t('account.payments.no_payments_found') }"
      row-attr="identifier"
      :rows="tableRows"
    >
      <template #item.plan="{ row }">
        <RuiSkeletonLoader
          v-if="showPlaceholderRows"
          class="h-5 w-32"
        />
        <template v-else-if="row.legacy">
          -
        </template>
        <template v-else>
          <div>{{ getPlanNameFor(t, { name: row.plan, durationInMonths: row.durationInMonths }) }}</div>
          <div
            v-if="row.isUpgrade && row.originalPlan"
            class="text-caption leading-3.5 text-rui-text-secondary whitespace-nowrap"
          >
            {{ t('account.payments.upgraded_from', { plan: toTitleCase(row.originalPlan) }) }}
          </div>
        </template>
      </template>
      <template #item.paidAt="{ row }">
        <RuiSkeletonLoader
          v-if="showPlaceholderRows"
          class="h-5 w-24"
        />
        <template v-else>
          {{ formatDate(row.paidAt, 'MMM DD, YYYY') }}
        </template>
      </template>
      <template #item.method="{ row }">
        <RuiSkeletonLoader
          v-if="showPlaceholderRows"
          class="h-5 w-16"
        />
        <template v-else>
          {{ row.method }}
        </template>
      </template>
      <template #item.eurAmount="{ row }">
        <RuiSkeletonLoader
          v-if="showPlaceholderRows"
          class="ml-auto h-5 w-16"
        />
        <PaymentAmountCell
          v-else
          :payment="row"
        />
      </template>
      <template #item.isRefund="{ row }">
        <RuiSkeletonLoader
          v-if="showPlaceholderRows"
          class="h-6 w-12"
          rounded="full"
        />
        <RuiChip
          v-else
          size="sm"
          variant="tonal"
          :color="row.isRefund ? 'info' : 'success'"
        >
          {{ row.isRefund ? t("account.payments.refunded") : t("account.payments.paid") }}
        </RuiChip>
      </template>

      <template #item.actions="{ row }">
        <RuiSkeletonLoader
          v-if="showPlaceholderRows"
          class="ml-auto h-5 w-20"
        />
        <ButtonLink
          v-else
          :to="invoiceUrl(row)"
          color="primary"
          external
          inline
        >
          {{ t('account.payments.download') }}
        </ButtonLink>
      </template>
    </RuiDataTable>
  </AccountSection>
</template>
