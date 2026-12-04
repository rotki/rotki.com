<script setup lang="ts">
import type { PremiumTierInfo, PremiumTierInfoDescription } from '~/types/tiers';
import { RuiButton, RuiIcon, RuiSkeletonLoader } from '@rotki/ui-library/components';
import { createReusableTemplate } from '@vueuse/core';
import { get } from '@vueuse/shared';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { ClientOnly, NuxtLink } from '#components';
import AppLogo from '~/components/common/AppLogo.vue';
import { usePremiumTiersInfo } from '~/composables/tiers/use-premium-tiers-info';

const { t } = useI18n({ useScope: 'global' });

const { tiersInformation, pending: isLoading } = usePremiumTiersInfo();

function findEntryTierName(tiers: PremiumTierInfo[]): string | undefined {
  let minPrice = Number.POSITIVE_INFINITY;
  let entryName: string | undefined;

  for (const tier of tiers) {
    const price = Number.parseFloat(tier.monthlyPlan?.price ?? '0');
    if (price > 0 && price < minPrice) {
      minPrice = price;
      entryName = tier.name;
    }
  }

  return entryName;
}

const suggestedTier = computed<PremiumTierInfo | undefined>(() => {
  const tiers = get(tiersInformation);
  if (tiers.length <= 1) {
    return tiers[0];
  }

  const entryName = findEntryTierName(tiers);
  return tiers.find(tier => tier.name !== entryName) ?? tiers[0];
});

const monthlyPrice = computed<string | undefined>(() => get(suggestedTier)?.monthlyPlan?.price);

const features = computed<PremiumTierInfoDescription[]>(() => get(suggestedTier)?.description?.slice(0, 4) || []);

const [DefineFeaturesSkeleton, ReuseFeaturesSkeleton] = createReusableTemplate();
</script>

<template>
  <DefineFeaturesSkeleton>
    <div class="grid gap-2">
      <div
        v-for="i in 4"
        :key="i"
        class="h-5 flex items-center gap-2"
      >
        <RuiSkeletonLoader
          class="h-4 w-4 shrink-0"
          rounded="sm"
        />
        <div class="flex-1 flex items-baseline gap-1.5">
          <RuiSkeletonLoader class="h-4 w-32" />
          <RuiSkeletonLoader class="h-4 w-24" />
        </div>
      </div>
    </div>
  </DefineFeaturesSkeleton>

  <div class="rounded-lg border border-default p-5 md:p-7">
    <div class="space-y-6">
      <!-- Header -->
      <div class="flex items-center gap-4">
        <div
          class="rounded-full w-12 h-12 flex items-center justify-center bg-linear-to-br from-rui-primary/10 to-rui-primary/5 shrink-0"
        >
          <AppLogo size="2" />
        </div>
        <div class="flex-1">
          <h3 class="text-h6 text-rui-text">
            {{ t('navigation_menu.rotki_premium') }}
          </h3>
          <div class="text-body-2 text-rui-text-secondary">
            {{ t('account.no_premium.tagline') }}
          </div>
        </div>
      </div>

      <!-- Features List -->
      <div>
        <div class="text-body-2 text-rui-text-secondary mb-3">
          {{ t('account.no_premium.features_starting_from') }}
        </div>
        <ClientOnly>
          <!-- The tiers the site was built with show while the live ones load -->
          <ReuseFeaturesSkeleton v-if="isLoading && features.length === 0" />
          <div
            v-else-if="features.length > 0"
            class="grid gap-2 motion-safe:animate-fade-in"
          >
            <div
              v-for="feature in features"
              :key="feature.label"
              class="flex items-start gap-2 text-body-2"
            >
              <RuiIcon
                name="lu-check"
                size="16"
                class="text-rui-success mt-0.5 shrink-0"
              />
              <span>{{ feature.label }}{{ typeof feature.value !== 'boolean' ? ':' : '' }}</span>
              <RuiIcon
                v-if="typeof feature.value === 'boolean' && feature.value"
                name="lu-circle-check"
                size="16"
                color="success"
                class="shrink-0"
              />
              <RuiIcon
                v-else-if="typeof feature.value === 'boolean' && !feature.value"
                name="lu-minus"
                size="16"
                class="text-rui-text-disabled shrink-0"
              />
              <span
                v-else
                class="font-medium"
              >
                {{ feature.value }}
              </span>
            </div>
          </div>
          <template #fallback>
            <ReuseFeaturesSkeleton />
          </template>
        </ClientOnly>
      </div>

      <!-- CTAs -->
      <div class="flex flex-col sm:flex-row gap-3">
        <NuxtLink
          to="/checkout/pay"
          class="sm:flex-1"
        >
          <RuiButton
            color="primary"
            class="w-full"
          >
            <template #prepend>
              <RuiIcon
                name="lu-sparkles"
                size="20"
              />
            </template>
            <span class="flex items-center gap-2">
              {{ t('account.no_premium.upgrade_now') }}
              <ClientOnly>
                <span
                  v-if="monthlyPrice"
                  class="text-xs opacity-90"
                >
                  {{ t('account.no_premium.upgrade_from', { price: monthlyPrice }) }}
                </span>
              </ClientOnly>
            </span>
          </RuiButton>
        </NuxtLink>
        <NuxtLink
          to="/pricing"
          class="sm:flex-1"
        >
          <RuiButton
            variant="outlined"
            color="primary"
            class="w-full"
          >
            {{ t('account.no_premium.view_all_plans') }}
          </RuiButton>
        </NuxtLink>
      </div>
    </div>
  </div>
</template>
