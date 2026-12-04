<script setup lang="ts">
import { DiscountType } from '@rotki/card-payment-common/schemas/discount';
import { RuiButton, RuiIcon, RuiTextField } from '@rotki/ui-library/components';
import { get } from '@vueuse/shared';
import { computed, onMounted } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRuntimeConfig } from '#app';
import ReferralCodeSkeleton from '~/components/account/home/ReferralCodeSkeleton.vue';
import ReferralShareButtons, { type ShareButton } from '~/components/account/home/ReferralShareButtons.vue';
import CopyButton from '~/components/common/CopyButton.vue';
import BlueskyIcon from '~/components/icons/BlueskyIcon.vue';
import FarcasterIcon from '~/components/icons/FarcasterIcon.vue';
import TwitterIcon from '~/components/icons/TwitterIcon.vue';
import WhatsAppIcon from '~/components/icons/WhatsAppIcon.vue';
import { useReferralCode } from '~/composables/account/use-referral-code';

const { t } = useI18n({ useScope: 'global' });

const {
  public: { baseUrl },
} = useRuntimeConfig();

const {
  hasReferralCode,
  initialLoading,
  loading,
  loadReferralCode,
  createCode,
  referralCode,
  referralData,
} = useReferralCode();

const discountText = computed<string>(() => {
  const data = get(referralData);
  if (!data || !data.hasReferral) {
    return '';
  }

  const { amount, discountType } = data.discount;
  if (discountType === DiscountType.PERCENTAGE) {
    return t('account.referral_code.discount_percentage', { percentage: amount });
  }
  return t('account.referral_code.discount_amount', { amount });
});

const discountAmount = computed<string>(() => {
  const data = get(referralData);
  if (!data || !data.hasReferral) {
    return '';
  }

  const { amount, discountType } = data.discount;
  if (discountType === DiscountType.PERCENTAGE) {
    return `${amount}%`;
  }
  return `${amount}€`;
});

const shareUrl = computed<string>(() => {
  const code = get(referralCode);
  if (!code) {
    return `${baseUrl}/products`;
  }
  return `${baseUrl}/products?ref=${encodeURIComponent(code)}`;
});

const shareMessage = computed<string>(() => {
  const code = get(referralCode);
  const discount = get(discountAmount);
  if (!code || !discount) {
    return '';
  }
  return t('account.referral_code.share_message', { discount, code });
});

const shareButtons = computed<ShareButton[]>(() => {
  const message = get(shareMessage);
  const subject = t('account.referral_code.email_subject');
  const url = get(shareUrl);

  return [{
    name: 'Twitter',
    customIcon: TwitterIcon,
    url: `https://x.com/intent/post?text=${encodeURIComponent(`${message} ${url}`)}`,
    colorClass: 'text-[#000000] dark:text-[#FFFFFF]',
  }, {
    name: 'Farcaster',
    customIcon: FarcasterIcon,
    url: `https://farcaster.xyz/~/compose?text=${encodeURIComponent(`${message} ${url}`)}`,
    colorClass: 'text-[#855DCD]',
  }, {
    name: 'Bluesky',
    customIcon: BlueskyIcon,
    url: `https://bsky.app/intent/compose?text=${encodeURIComponent(`${message} ${url}`)}`,
    colorClass: 'text-[#1285FE]',
  }, {
    name: 'WhatsApp',
    customIcon: WhatsAppIcon,
    url: `https://wa.me/?text=${encodeURIComponent(`${message} ${url}`)}`,
    colorClass: 'text-[#25D366]',
  }, {
    name: 'Email',
    icon: 'lu-mail',
    url: `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(`${message}\n\n${url}`)}`,
    colorClass: 'text-rui-text-secondary',
  }];
});

async function generateCode(): Promise<void> {
  await createCode();
}

onMounted(async () => {
  await loadReferralCode();
});
</script>

<template>
  <ReferralCodeSkeleton v-if="initialLoading" />
  <div
    v-else-if="hasReferralCode"
    class="space-y-5 motion-safe:animate-fade-in"
  >
    <div class="flex flex-col md:flex-row md:items-center gap-4">
      <RuiTextField
        id="referral-code"
        :model-value="referralCode"
        :disabled="loading"
        :label="t('account.referral_code.code')"
        readonly
        dense
        details="hidden"
        color="primary"
        class="md:flex-1 [&_input]:font-mono"
      >
        <template #append>
          <div class="h-6 border-r border-rui-grey-400 ml-2 mr-1" />
          <CopyButton :model-value="referralCode" />
        </template>
      </RuiTextField>
    </div>

    <ReferralShareButtons :buttons="shareButtons" />

    <p
      v-if="discountText"
      class="flex items-start gap-2 text-body-2 text-rui-text-secondary"
    >
      <RuiIcon
        name="lu-gift"
        size="16"
        class="mt-0.5 shrink-0 text-rui-success"
      />
      {{ discountText }}
    </p>
  </div>

  <div
    v-else
    class="flex flex-col items-start gap-4 motion-safe:animate-fade-in"
  >
    <p class="text-body-2 text-rui-text-secondary">
      {{ t('account.referral_code.not_created') }}
    </p>
    <RuiButton
      color="primary"
      :loading="loading"
      @click="generateCode()"
    >
      <template #prepend>
        <RuiIcon
          name="lu-plus"
          size="16"
        />
      </template>
      {{ t('actions.create') }}
    </RuiButton>
  </div>
</template>
