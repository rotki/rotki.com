<script setup lang="ts">
import { onBeforeRouteLeave } from 'vue-router';
import { definePageMeta } from '#app/composables/pages';
import { useAutoLogout } from '~/composables/account/use-auto-logout';
import { usePageSeoNoIndex } from '~/composables/use-page-seo';
import PaypalPayment from '~/modules/checkout/components/paypal/PaypalPayment.vue';

definePageMeta({
  auth: true,
  layout: 'checkout',
  middleware: ['valid-plan-id'],
  requiresSubscriber: true,
  requiresVerified: true,
});

usePageSeoNoIndex('pay with paypal');

useAutoLogout();

onBeforeRouteLeave((to): false => {
  window.location.href = to.fullPath;
  return false;
});
</script>

<template>
  <PaypalPayment />
</template>
