<script setup lang="ts">
const { message } = defineProps<{
  /** The backend's own words for why the sign in was refused. */
  message: string;
}>();

const SUPPORT_EMAIL = 'support@rotki.com';
</script>

<template>
  <p>{{ message }}</p>
  <!-- These users cannot sign in, so the resend button on the account pages is out of reach -->
  <i18n-t
    keypath="auth.login.unverified.hint"
    scope="global"
    tag="p"
    class="mt-1"
  >
    <template #email>
      <a
        :href="`mailto:${SUPPORT_EMAIL}`"
        class="underline"
      >
        {{ SUPPORT_EMAIL }}
      </a>
    </template>
  </i18n-t>
</template>
