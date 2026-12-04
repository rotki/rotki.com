<script setup lang="ts">
import type { UserPayment } from '~/types/account';
import { RuiSkeletonLoader } from '@rotki/ui-library/components';
import { get } from '@vueuse/shared';
import { storeToRefs } from 'pinia';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { NuxtLink } from '#components';
import OverviewReferralCode from '~/components/account/home/OverviewReferralCode.vue';
import ButtonLink from '~/components/common/ButtonLink.vue';
import { useCredit } from '~/composables/account/use-credit';
import { useUserDevices } from '~/composables/account/use-user-devices';
import { useUserPayments } from '~/composables/account/use-user-payments';
import { useMainStore } from '~/store';
import { formatDate } from '~/utils/date';
import { invoiceUrl, latestPayment } from '~/utils/payments';
import { formatCurrency, formatDecimalString } from '~/utils/text';

const { t } = useI18n({ useScope: 'global' });

/** Credit and referrals need a confirmed e-mail address, as on Billing. */
const { account } = storeToRefs(useMainStore());
const emailConfirmed = computed<boolean>(() => get(account)?.emailConfirmed ?? false);
const isSubscriber = computed<boolean>(() => get(account)?.hasActiveSubscription ?? false);

const { userDevices, loading: devicesLoading } = useUserDevices();
const { balance, initialLoading: creditLoading, loadFailed: creditFailed } = useCredit({ loadWhen: emailConfirmed });
const { userPayments, loading: paymentsLoading } = useUserPayments();

const lastPayment = computed<UserPayment | undefined>(() => latestPayment(get(userPayments)));

const creditText = computed<string>(() => get(creditFailed)
  ? t('account.credit.load_failed')
  : t('account.credit.balance_eur', { amount: formatDecimalString(get(balance)) }));
</script>

<template>
  <div class="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
    <NuxtLink
      to="/home/devices"
      class="group rounded-lg border border-default p-5 flex flex-col gap-1 transition-colors hover:border-rui-primary/40 focus-visible:outline-2 focus-visible:outline-rui-primary"
    >
      <span class="text-caption font-medium uppercase tracking-wide text-rui-text-secondary">
        {{ t('account.overview.devices') }}
      </span>
      <RuiSkeletonLoader
        v-if="devicesLoading && userDevices.length === 0"
        class="h-8 w-24"
      />
      <span
        v-else
        class="text-h5 text-rui-text tabular-nums motion-safe:animate-fade-in"
      >
        {{ t('account.overview.devices_connected', { count: userDevices.length }, userDevices.length) }}
      </span>
      <span class="mt-1 text-body-2 font-medium text-rui-primary group-hover:underline">
        {{ t('account.overview.manage_devices') }}
      </span>
    </NuxtLink>

    <div
      v-if="emailConfirmed"
      class="rounded-lg border border-default p-5 flex flex-col gap-1 min-w-0"
      data-testid="overview-credit"
    >
      <span class="text-caption font-medium uppercase tracking-wide text-rui-text-secondary">
        {{ t('account.credit.balance') }}
      </span>
      <RuiSkeletonLoader
        v-if="creditLoading"
        class="h-8 w-24"
      />
      <span
        v-else
        class="text-h5 text-rui-text tabular-nums motion-safe:animate-fade-in"
      >
        {{ creditText }}
      </span>
      <OverviewReferralCode class="mt-3" />
      <NuxtLink
        to="/home/billing#refer-a-friend"
        external
        class="mt-3 self-start text-body-2 font-medium text-rui-primary hover:underline focus-visible:outline-2 focus-visible:outline-rui-primary"
      >
        {{ t('account.overview.share_referral') }}
      </NuxtLink>
    </div>

    <div class="rounded-lg border border-default p-5 flex flex-col gap-1">
      <span class="text-caption font-medium uppercase tracking-wide text-rui-text-secondary">
        {{ t('account.overview.last_payment') }}
      </span>
      <!-- A subscriber has paid before, so the date line under the amount is held for them -->
      <template v-if="paymentsLoading && !lastPayment">
        <RuiSkeletonLoader class="h-8 w-24" />
        <div
          v-if="isSubscriber"
          class="mt-1 h-5 flex items-center"
        >
          <RuiSkeletonLoader class="h-3.5 w-36" />
        </div>
      </template>
      <template v-else-if="lastPayment">
        <span class="text-h5 text-rui-text tabular-nums motion-safe:animate-fade-in">
          {{ t('account.credit.balance_eur', { amount: formatCurrency(lastPayment.eurAmount) }) }}
        </span>
        <span class="mt-1 text-body-2 text-rui-text-secondary motion-safe:animate-fade-in">
          {{ formatDate(lastPayment.paidAt, 'MMM DD, YYYY') }} ·
          <ButtonLink
            :to="invoiceUrl(lastPayment)"
            color="primary"
            external
            inline
          >
            {{ t('account.overview.invoice') }}
          </ButtonLink>
        </span>
      </template>
      <span
        v-else
        class="text-body-1 text-rui-text-secondary motion-safe:animate-fade-in"
      >
        {{ t('account.overview.no_payments') }}
      </span>
    </div>
  </div>
</template>
