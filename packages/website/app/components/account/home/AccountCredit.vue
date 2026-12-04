<script setup lang="ts">
import type { CreditEntry } from '~/types/account';
import { RuiButton, RuiCard, RuiDialog, RuiSkeletonLoader } from '@rotki/ui-library/components';
import { type DeepReadonly, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import AccountCreditHistoryTable from '~/components/account/home/AccountCreditHistoryTable.vue';
import { formatDecimalString } from '~/utils/text';

/** The balance and its history, loaded by the page, which also offers the refresh. */
const { balance, history, initialLoading, loadFailed = false } = defineProps<{
  balance: string;
  history: DeepReadonly<CreditEntry[]>;
  initialLoading: boolean;
  /** The balance could not be loaded, so showing it would read as having none. */
  loadFailed?: boolean;
}>();

const { t } = useI18n({ useScope: 'global' });

const historyOpen = ref<boolean>(false);

function formatEur(value: string): string {
  return t('account.credit.balance_eur', { amount: formatDecimalString(value) });
}
</script>

<template>
  <div class="rounded-lg bg-rui-grey-50 dark:bg-rui-grey-900 p-4 md:p-5">
    <p class="text-caption font-medium uppercase tracking-wide text-rui-text-secondary">
      {{ t('account.credit.balance') }}
    </p>

    <p
      v-if="loadFailed && !initialLoading"
      class="mt-1 text-body-1 text-rui-text"
      data-testid="credit-load-failed"
    >
      {{ t('account.credit.load_failed') }}
    </p>
    <!-- Only the balance and the history row wait for data; the disclaimer shows at once, so the panel keeps its height -->
    <template v-else>
      <div class="h-[2.375rem] flex items-center">
        <RuiSkeletonLoader
          v-if="initialLoading"
          class="h-8 w-32"
        />
        <p
          v-else
          class="text-h4 text-rui-text tabular-nums motion-safe:animate-fade-in"
        >
          {{ formatEur(balance) }}
        </p>
      </div>
      <p class="mt-2 text-caption text-rui-text-secondary text-pretty">
        {{ t('account.credit.disclaimer') }}
      </p>
      <div class="mt-3 min-h-9 flex items-center">
        <RuiSkeletonLoader
          v-if="initialLoading"
          class="h-7 w-28"
        />
        <RuiButton
          v-else-if="history.length > 0"
          variant="text"
          color="primary"
          class="-ml-2 motion-safe:animate-fade-in"
          @click="historyOpen = true"
        >
          {{ t('account.credit.history.title') }}
        </RuiButton>
        <p
          v-else
          class="text-caption text-rui-text-secondary motion-safe:animate-fade-in"
        >
          {{ t('account.credit.empty_history') }}
        </p>
      </div>
    </template>

    <RuiDialog
      v-model="historyOpen"
      max-width="760"
    >
      <RuiCard>
        <template #header>
          {{ t('account.credit.history.title') }}
        </template>
        <AccountCreditHistoryTable :rows="history" />
        <div class="flex justify-end pt-4">
          <RuiButton
            variant="text"
            color="primary"
            @click="historyOpen = false"
          >
            {{ t('actions.close') }}
          </RuiButton>
        </div>
      </RuiCard>
    </RuiDialog>
  </div>
</template>
