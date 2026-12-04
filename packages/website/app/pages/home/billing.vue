<script lang="ts" setup>
import type { Subscription as UserSubscription } from '@rotki/card-payment-common/schemas/subscription';
import { RuiSkeletonLoader } from '@rotki/ui-library/components';
import { get } from '@vueuse/shared';
import { storeToRefs } from 'pinia';
import { type ComponentPublicInstance, computed, nextTick, useTemplateRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute } from '#app';
import { definePageMeta } from '#app/composables/pages';
import AccountCredit from '~/components/account/home/AccountCredit.vue';
import AccountSection from '~/components/account/home/AccountSection.vue';
import InvoiceDetails from '~/components/account/home/InvoiceDetails.vue';
import PaymentCardSkeleton from '~/components/account/home/payment-methods/PaymentCardSkeleton.vue';
import SavedCards from '~/components/account/home/payment-methods/SavedCards.vue';
import PaymentsTable from '~/components/account/home/PaymentsTable.vue';
import ReferralCode from '~/components/account/home/ReferralCode.vue';
import RefreshButton from '~/components/account/home/RefreshButton.vue';
import SubscriptionTable from '~/components/account/home/SubscriptionTable.vue';
import { useCredit } from '~/composables/account/use-credit';
import { useSubscriptionActions } from '~/composables/subscription/use-subscription-actions';
import { useUserSubscriptions } from '~/composables/subscription/use-user-subscriptions';
import { useAvailablePlans } from '~/composables/tiers/use-available-plans';
import { usePageSeoNoIndex } from '~/composables/use-page-seo';
import { usePaymentCards } from '~/modules/checkout/composables/use-payment-cards';
import { useMainStore } from '~/store';

usePageSeoNoIndex('Billing');

definePageMeta({
  auth: true,
  layout: 'account',
});

const { t } = useI18n({ useScope: 'global' });
const route = useRoute();

/** Overview links here with this hash. */
const REFERRAL_SECTION_ID = 'refer-a-friend';
const referralSection = useTemplateRef<ComponentPublicInstance>('referralSection');

const { account, cardPaymentChecked, hasCardPayment, hasCardPaymentLikely } = storeToRefs(useMainStore());
const { userSubscriptions, initialLoading: subscriptionsInitialLoading } = useUserSubscriptions();
const { cards: savedCards } = usePaymentCards();

/** A card can be saved without ever paying with it, such as after a failed checkout, and has to stay removable. */
const showCards = computed<boolean>(() => get(hasCardPayment) || get(savedCards).length > 0);

const emailConfirmed = computed<boolean>(() => get(account)?.emailConfirmed ?? false);
const {
  balance,
  history: creditHistory,
  initialLoading: creditInitialLoading,
  load: loadCredit,
  loadFailed: creditLoadFailed,
  loading: creditLoading,
} = useCredit({ loadWhen: emailConfirmed });
const pending = computed<UserSubscription[]>(() => get(userSubscriptions).filter(sub => sub.pending));

const { displayActions } = useSubscriptionActions();
const { availablePlans } = useAvailablePlans();

/**
 * Fold the subscriptions only when none would show an action button: no cancel, renew, resume or pending payment.
 * Until the list loads, an active subscription is the best guess that one has something to do.
 */
function isSubscriptionsFolded(): boolean {
  if (get(subscriptionsInitialLoading))
    return !(get(account)?.hasActiveSubscription ?? false);
  return !get(userSubscriptions).some(sub => displayActions(sub, get(availablePlans)));
}

const subscriptionsFolded = computed<boolean>(isSubscriptionsFolded);

/** The referral section renders once the account has loaded, after the browser looked for the hash, so the jump happens here. */
const stopReferralScroll = watch(referralSection, async (section) => {
  if (!section)
    return;
  stopReferralScroll();
  if (route.hash !== `#${REFERRAL_SECTION_ID}`)
    return;
  await nextTick();
  (section.$el as HTMLElement).scrollIntoView();
});
</script>

<template>
  <div class="space-y-12">
    <SavedCards v-if="showCards" />
    <!-- Holds the card section's space until the store knows whether the account pays by card, unless it did not last time -->
    <div
      v-else-if="!cardPaymentChecked && hasCardPaymentLikely"
      aria-hidden="true"
    >
      <!-- AccountSection's header: title and description, the Add card button wrapping below on phones -->
      <div class="mb-5 flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div class="min-w-48 max-w-2xl grow basis-0">
          <div class="h-8 flex items-center">
            <RuiSkeletonLoader class="h-6 w-40" />
          </div>
          <div class="mt-1 h-5 flex items-center">
            <RuiSkeletonLoader class="h-4 w-64 max-w-full" />
          </div>
        </div>
        <RuiSkeletonLoader class="h-9 w-30" />
      </div>
      <PaymentCardSkeleton />
    </div>

    <AccountSection
      v-if="emailConfirmed"
      :id="REFERRAL_SECTION_ID"
      ref="referralSection"
      class="scroll-mt-6"
      :title="t('account.billing.referral.title')"
      :description="t('account.billing.referral.description')"
    >
      <template #actions>
        <RefreshButton
          :loading="creditLoading"
          :disabled="creditInitialLoading"
          @refresh="loadCredit()"
        />
      </template>
      <div class="rounded-lg border border-default p-4 md:p-6 grid gap-6 lg:gap-8 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <ReferralCode />
        <AccountCredit
          :balance="balance"
          :history="creditHistory"
          :initial-loading="creditInitialLoading"
          :load-failed="creditLoadFailed"
        />
      </div>
    </AccountSection>

    <PaymentsTable :pending="pending" />
    <SubscriptionTable
      v-if="emailConfirmed"
      :folded="subscriptionsFolded"
    />
    <InvoiceDetails />
  </div>
</template>
