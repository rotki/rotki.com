<script setup lang="ts">
import type { PremiumTierInfoDescription } from '~/types/tiers';
import { RuiButton, RuiIcon, RuiSkeletonLoader } from '@rotki/ui-library/components';
import { get } from '@vueuse/shared';
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';

const { limits, loading = false } = defineProps<{
  limits: PremiumTierInfoDescription[];
  /**
   * Draws the text as skeleton bars, one per wrapped line, so a skeleton takes the room of the real list.
   */
  loading?: boolean;
}>();

const TEXT_SKELETON = 'text-transparent box-decoration-clone rounded-xs animate-pulse bg-rui-neutral-200 dark:bg-rui-neutral-800';

const { t } = useI18n({ useScope: 'global' });

const showAllLimits = ref<boolean>(false);

const displayedLimits = computed<PremiumTierInfoDescription[]>(() => {
  const showAll = get(showAllLimits);

  if (showAll || limits.length <= 4) {
    return limits;
  }

  return limits.slice(0, 4);
});

const hasMoreLimits = computed<boolean>(() => limits.length > 4);

function formatLimitValue(value: string | number | boolean): string {
  if (typeof value === 'boolean') {
    return value ? t('account.subscriptions.included') : t('account.subscriptions.not_included');
  }
  if (typeof value === 'number') {
    return value.toLocaleString();
  }
  return String(value);
}
</script>

<template>
  <div
    v-if="limits.length > 0"
    :aria-hidden="loading || undefined"
  >
    <p class="text-caption font-medium uppercase tracking-wide text-rui-text-secondary">
      <span :class="{ [TEXT_SKELETON]: loading }">{{ t('account.subscriptions.plan_limits') }}</span>
    </p>
    <dl class="mt-3 grid gap-x-8 gap-y-4 sm:grid-cols-2 xl:grid-cols-4">
      <div
        v-for="limit in displayedLimits"
        :key="limit.label"
        class="min-w-0"
      >
        <dt class="text-body-2 text-rui-text-secondary">
          <span :class="{ [TEXT_SKELETON]: loading }">{{ limit.label }}</span>
        </dt>
        <dd class="mt-0.5 flex items-center gap-1.5 text-body-2 font-medium text-rui-text">
          <template v-if="typeof limit.value === 'boolean'">
            <RuiSkeletonLoader
              v-if="loading"
              class="size-4 shrink-0"
              rounded="full"
            />
            <RuiIcon
              v-else
              :name="limit.value ? 'lu-circle-check' : 'lu-minus'"
              size="16"
              :class="limit.value ? 'text-rui-success' : 'text-rui-text-secondary'"
            />
          </template>
          <!-- The outer span is the flex item; the bars go on inline text so a wrapped value gets one per line -->
          <span><span :class="{ [TEXT_SKELETON]: loading }">{{ formatLimitValue(limit.value) }}</span></span>
        </dd>
      </div>
    </dl>

    <RuiButton
      v-if="hasMoreLimits"
      variant="text"
      color="primary"
      size="sm"
      class="mt-2 -ml-2"
      :class="{ 'invisible relative': loading }"
      :disabled="loading"
      @click="showAllLimits = !showAllLimits"
    >
      <template #prepend>
        <RuiIcon
          :name="showAllLimits ? 'lu-chevron-up' : 'lu-chevron-down'"
          size="16"
        />
      </template>
      {{ showAllLimits ? t('common.show_less') : t('common.show_more') }}
      <RuiSkeletonLoader
        v-if="loading"
        class="visible absolute inset-y-0 left-2 right-0 pointer-events-none"
      />
    </RuiButton>
  </div>
</template>
