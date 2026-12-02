<script setup lang="ts">
/**
 * The crypto send page's own frame, shown while the payment is created so nothing moves when it arrives.
 * The plan and its price are already known, so the order summary is the real card; only the payment
 * details are placeholders. It is at least a screen tall because the page that follows is taller,
 * so the footer stays below the fold.
 */
import type { PaymentBreakdownResponse, SelectedPlan } from '@rotki/card-payment-common/schemas/plans';
import CheckoutPanel from '@rotki/checkout-ui/components/CheckoutPanel.vue';
import PaymentPage from '@rotki/checkout-ui/components/PaymentPage.vue';
import { useOrderTotals } from '@rotki/checkout-ui/composables/order-totals';
import { RuiSkeletonLoader } from '@rotki/ui-library/components';
import { useI18n } from 'vue-i18n';
import OrderSummaryCard from '~/modules/checkout/components/common/OrderSummaryCard.vue';

const { plan, breakdown, upgradeSubId } = defineProps<{
  plan?: SelectedPlan;
  breakdown?: PaymentBreakdownResponse;
  upgradeSubId?: string;
}>();

const { t } = useI18n({ useScope: 'global' });

const { total } = useOrderTotals({ plan: () => plan, breakdown: () => breakdown, upgrade: () => !!upgradeSubId });
</script>

<template>
  <div
    aria-busy="true"
    class="min-h-svh"
    data-testid="crypto-payment-loading"
  >
    <span
      role="status"
      class="sr-only"
    >
      {{ t('common.loading') }}
    </span>
    <!-- The send page puts the crypto amount under the total; a blank line keeps the bar's height until it arrives. -->
    <PaymentPage
      :title="t('checkout_crypto.send_title')"
      :total="total"
      total-note="&nbsp;"
      inert
    >
      <CheckoutPanel as="div">
        <div class="flex items-center justify-between gap-4">
          <RuiSkeletonLoader class="h-6 w-40" />
          <RuiSkeletonLoader class="h-7 w-20" />
        </div>
        <div class="flex items-center gap-3">
          <RuiSkeletonLoader class="size-8 rounded-full" />
          <RuiSkeletonLoader class="h-4 w-48" />
        </div>
      </CheckoutPanel>

      <CheckoutPanel as="div">
        <RuiSkeletonLoader class="h-6 w-56" />
        <RuiSkeletonLoader class="h-11 w-full" />
        <RuiSkeletonLoader class="h-16 w-full" />
        <div class="flex flex-col sm:flex-row gap-2 sm:gap-4">
          <RuiSkeletonLoader class="h-10 w-full sm:w-44" />
          <RuiSkeletonLoader class="h-10 w-full sm:w-36" />
        </div>
        <div class="flex flex-col sm:flex-row gap-4 pt-4 border-t border-rui-divider">
          <RuiSkeletonLoader class="size-40 shrink-0" />
          <div class="flex flex-col gap-3 grow min-w-0">
            <template
              v-for="field in 2"
              :key="field"
            >
              <RuiSkeletonLoader class="h-4 w-24" />
              <RuiSkeletonLoader class="h-10 w-full" />
            </template>
          </div>
        </div>
        <RuiSkeletonLoader class="h-4 w-3/4" />
      </CheckoutPanel>

      <template #summary>
        <OrderSummaryCard
          :selected-plan="plan"
          :breakdown="breakdown"
          :upgrade-sub-id="upgradeSubId"
          is-crypto
          disabled
        />
      </template>
    </PaymentPage>
  </div>
</template>
