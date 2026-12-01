<script setup lang="ts">
import { onBeforeMount } from 'vue';
import { useI18n } from 'vue-i18n';
import { useHead, useRuntimeConfig } from '#app';
import { defineLazyHydrationComponent } from '#app/composables/lazy-hydration';
import { definePageMeta } from '#app/composables/pages';
import DynamicMessageDisplay from '~/components/home/DynamicMessageDisplay.vue';
import HomeBanner from '~/components/home/HomeBanner.vue';
import { useDynamicMessages } from '~/composables/use-dynamic-messages';
import { usePageSeo } from '~/composables/use-page-seo';

/*
 * Everything below the hero is prerendered as usual but loads its code only when it scrolls into
 * view, so the first paint does not share the connection with it.
 */
const FeatureList = defineLazyHydrationComponent('visible', () => import('~/components/home/features/FeatureList.vue'));
const WhyRotki = defineLazyHydrationComponent('visible', () => import('~/components/home/WhyRotki.vue'));
const McpSpotlight = defineLazyHydrationComponent('visible', () => import('~/components/home/McpSpotlight.vue'));
const Testimonials = defineLazyHydrationComponent('visible', () => import('~/components/home/testimonials/Testimonials.vue'));
const PremiumFeatures = defineLazyHydrationComponent('visible', () => import('~/components/home/PremiumFeatures.vue'));
const PricingSection = defineLazyHydrationComponent('visible', () => import('~/components/pricings/PricingSection.vue'));
const HomeFaq = defineLazyHydrationComponent('visible', () => import('~/components/home/HomeFaq.vue'));
const DownloadCallToAction = defineLazyHydrationComponent('visible', () => import('~/components/common/DownloadCallToAction.vue'));

const { t } = useI18n({ useScope: 'global' });

const title = 'rotki: open source crypto portfolio tracker and tax tool';

const description
  = 'Open source, local-first crypto portfolio tracker. Connect exchanges, wallets and DeFi, decode your history and create profit and loss reports, privately.';

const keywords = `portfolio,portfolio-tracking,cryptocurrency-portfolio-tracker,cryptocurrency,bitcoin,ethereum,
privacy,opensource,accounting,asset-management,taxes,tax-reporting`;

usePageSeo(title, description, '/', { keywords });
useHead({
  titleTemplate: '',
});

const { public: { baseUrl } } = useRuntimeConfig();
useHead({
  script: [{
    type: 'application/ld+json',
    innerHTML: JSON.stringify({
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'WebSite',
          '@id': `${baseUrl}/#website`,
          'name': 'rotki',
          'url': `${baseUrl}/`,
          'publisher': { '@id': `${baseUrl}/#organization` },
        },
        {
          '@type': 'SoftwareApplication',
          '@id': `${baseUrl}/#software`,
          'name': 'rotki',
          'description': description,
          'applicationCategory': 'FinanceApplication',
          'operatingSystem': 'Windows, macOS, Linux',
          'url': `${baseUrl}/`,
          'downloadUrl': `${baseUrl}/download`,
          'screenshot': `${baseUrl}/img/screenshots/1-sc-dashboard.webp`,
          'license': 'https://www.gnu.org/licenses/agpl-3.0.html',
          'isAccessibleForFree': true,
          'offers': {
            '@type': 'Offer',
            'price': '0',
            'priceCurrency': 'EUR',
          },
          'publisher': { '@id': `${baseUrl}/#organization` },
        },
      ],
    }),
  }],
});

const { fetchMessages, activeDashboardMessages } = useDynamicMessages();

onBeforeMount(() => {
  fetchMessages();
});

definePageMeta({
  landing: true,
});
</script>

<template>
  <!-- The messages arrive after load; laid over the hero's top padding, they move nothing -->
  <div class="relative">
    <DynamicMessageDisplay
      v-if="activeDashboardMessages.length > 0"
      class="absolute inset-x-0 top-0 z-10"
      :messages="activeDashboardMessages"
    />
    <HomeBanner />
  </div>
  <FeatureList />
  <WhyRotki class="render-when-near" />
  <McpSpotlight class="render-when-near" />
  <Testimonials class="render-when-near" />
  <PremiumFeatures class="render-when-near" />
  <section
    id="pricing"
    class="pt-4 scroll-mt-8 render-when-near"
  >
    <div class="container flex flex-col items-center text-center gap-3 mb-14">
      <h2 class="text-h3 font-bold!">
        {{ t('home.pricing.title') }}
      </h2>
      <p class="text-body-1 text-rui-text-secondary max-w-[560px]">
        {{ t('home.pricing.detail') }}
      </p>
    </div>
    <PricingSection compact />
  </section>
  <HomeFaq class="render-when-near" />
  <DownloadCallToAction class="render-when-near" />
</template>
