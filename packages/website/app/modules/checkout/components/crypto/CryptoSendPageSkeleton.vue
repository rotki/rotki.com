<script setup lang="ts">
/**
 * The crypto send page's own frame with placeholders, shown while the payment is created,
 * so nothing moves when the payment details arrive.
 */
import CheckoutPanel from '@rotki/checkout-ui/components/CheckoutPanel.vue';
import PaymentPage from '@rotki/checkout-ui/components/PaymentPage.vue';
import { RuiSkeletonLoader } from '@rotki/ui-library/components';
import { useI18n } from 'vue-i18n';

const { total } = defineProps<{
  /** Amount due, already known from the plan; shown on the summary bar on phones. */
  total?: string;
}>();

const { t } = useI18n({ useScope: 'global' });

/** The send page puts the crypto amount under the total; a blank line keeps the bar's height until it arrives. */
const totalNote = '\u{A0}';
</script>

<template>
  <div
    role="status"
    aria-busy="true"
    data-testid="crypto-payment-loading"
  >
    <span class="sr-only">{{ t('common.loading') }}</span>
    <PaymentPage
      :title="t('checkout_crypto.send_title')"
      :total="total"
      :total-note="total ? totalNote : undefined"
      aria-hidden="true"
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
            <RuiSkeletonLoader class="h-4 w-24" />
            <RuiSkeletonLoader class="h-10 w-full" />
            <RuiSkeletonLoader class="h-4 w-24" />
            <RuiSkeletonLoader class="h-10 w-full" />
          </div>
        </div>
        <RuiSkeletonLoader class="h-4 w-3/4" />
      </CheckoutPanel>

      <template #summary>
        <div class="flex flex-col gap-4">
          <RuiSkeletonLoader class="h-6 w-36" />
          <RuiSkeletonLoader class="h-4 w-48" />
          <RuiSkeletonLoader class="h-4 w-full" />
          <RuiSkeletonLoader class="h-4 w-full" />
          <RuiSkeletonLoader class="h-8 w-full" />
        </div>
      </template>
    </PaymentPage>
  </div>
</template>
