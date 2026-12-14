<script setup lang="ts">
import type { PremiumTierInfoDescription } from '~/types/tiers';
import { RuiSkeletonLoader } from '@rotki/ui-library/components';
import { get } from '@vueuse/shared';
import { computed } from 'vue';
import PlanLimitsList from '~/components/account/home/PlanLimitsList.vue';
import { usePremiumTiersInfo } from '~/composables/tiers/use-premium-tiers-info';

const { tiersInformation } = usePremiumTiersInfo();

/**
 * The limits of the plan whose first four entries (the ones shown before "Show more") have the most
 * text. The subscription, and so its plan, is not loaded yet, and the plans share most of their limits.
 */
const placeholderLimits = computed<PremiumTierInfoDescription[]>(() => {
  let longest: PremiumTierInfoDescription[] = [];
  let longestLength = -1;
  for (const { description = [] } of get(tiersInformation)) {
    const length = description.slice(0, 4).reduce((sum, { label, value }) => sum + label.length + String(value).length, 0);
    if (length > longestLength) {
      longest = description;
      longestLength = length;
    }
  }
  return longest;
});
</script>

<template>
  <div class="rounded-lg border border-default p-5 md:p-7 flex flex-col gap-7">
    <!-- Mirrors ActiveSubscriptionCard: each skeleton sits in a box of its text's line height, and the
         buttons have the real buttons' widths so they wrap the same way on narrow screens. -->
    <div class="min-w-0 flex flex-col gap-6">
      <div class="flex flex-wrap items-center gap-3">
        <div class="h-8 flex items-center">
          <RuiSkeletonLoader class="h-7 w-48" />
        </div>
        <RuiSkeletonLoader
          class="h-6 w-16"
          rounded="full"
        />
      </div>
      <!-- Next billing: caption, amount (text-h5), date. Created: caption, date (text-body-1), relative time. -->
      <div class="flex flex-wrap gap-x-12 gap-y-5">
        <div>
          <div class="h-5 flex items-center">
            <RuiSkeletonLoader class="h-3 w-24" />
          </div>
          <div class="mt-1 h-8 flex items-center">
            <RuiSkeletonLoader class="h-7 w-28" />
          </div>
          <div class="mt-0.5 h-5 flex items-center">
            <RuiSkeletonLoader class="h-3.5 w-36" />
          </div>
        </div>
        <div>
          <div class="h-5 flex items-center">
            <RuiSkeletonLoader class="h-3 w-24" />
          </div>
          <div class="mt-1 h-6 flex items-center">
            <RuiSkeletonLoader class="h-5 w-32" />
          </div>
          <div class="mt-0.5 h-5 flex items-center">
            <RuiSkeletonLoader class="h-3.5 w-20" />
          </div>
        </div>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <RuiSkeletonLoader class="h-9 w-36" />
        <RuiSkeletonLoader class="h-9 w-46" />
        <RuiSkeletonLoader class="h-9 w-28" />
      </div>
    </div>
    <div class="rounded-lg bg-rui-grey-50 dark:bg-rui-grey-900 p-5">
      <!-- The real limits drawn as bars, so long labels wrap the way they will in the card -->
      <PlanLimitsList
        v-if="placeholderLimits.length > 0"
        :limits="placeholderLimits"
        loading
      />
      <template v-else>
        <div class="h-4 flex items-center">
          <RuiSkeletonLoader class="h-3.5 w-36" />
        </div>
        <!-- The limits grid of PlanLimitsList, then its Show more button -->
        <div class="mt-3 grid gap-x-8 gap-y-4 sm:grid-cols-2 xl:grid-cols-4">
          <div
            v-for="i in 4"
            :key="i"
          >
            <div class="h-5 flex items-center">
              <RuiSkeletonLoader class="h-3.5 w-32" />
            </div>
            <div class="mt-0.5 h-5 flex items-center">
              <RuiSkeletonLoader class="h-4 w-40" />
            </div>
          </div>
        </div>
        <RuiSkeletonLoader class="mt-2 h-7 w-24" />
      </template>
    </div>
  </div>
</template>
