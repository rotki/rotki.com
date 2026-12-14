<script setup lang="ts">
import type { LoginFailure } from '~/types/login';
import { type LoginFailedReason, LoginFailedReasons, SigilEvents } from '@rotki/sigil';
import { RuiAlert, RuiButton, RuiRevealableTextField, RuiTextField } from '@rotki/ui-library/components';
import { get, set } from '@vueuse/shared';
import { computed, onMounted, ref, useTemplateRef } from 'vue';
import { useI18n } from 'vue-i18n';
import { z } from 'zod';
import { navigateTo, useRoute } from '#app';
import { ClientOnly } from '#components';
import AuthShell from '~/components/account/AuthShell.vue';
import LoginUnverifiedNotice from '~/components/account/login/LoginUnverifiedNotice.vue';
import AltchaWidget from '~/components/common/AltchaWidget.client.vue';
import ButtonLink from '~/components/common/ButtonLink.vue';
import { useSigilEvents } from '~/composables/chronicling/use-sigil-events';
import { useFormRules } from '~/composables/use-form-rules';
import { useZodForm } from '~/composables/use-zod-form';
import { useMainStore } from '~/store';
import { getSingleRouteParam } from '~/utils/query';
import { getSafeRedirectUrl } from '~/utils/redirect';
import { tryAgainIn } from '~/utils/wait-time';

const FAILED_REASONS: Record<LoginFailure['reason'], LoginFailedReason> = {
  error: LoginFailedReasons.SERVER_ERROR,
  invalid: LoginFailedReasons.INVALID_CREDENTIALS,
  throttled: LoginFailedReasons.TOO_MANY_ATTEMPTS,
  unverified: LoginFailedReasons.UNVERIFIED_EMAIL,
};

const username = ref<string>('');
const password = ref<string>('');
const loading = ref<boolean>(false);
const failure = ref<LoginFailure>();
const hadError = ref<boolean>(false);
/** Focusing a field clears only this marking; the alert keeps its text so the form below it does not move. */
const fieldsMarked = ref<boolean>(false);
const captcha = useTemplateRef<InstanceType<typeof AltchaWidget>>('captcha');

const { t } = useI18n({ useScope: 'global' });

const { required } = useFormRules();

const form = useZodForm(z.object({
  username: required(t('auth.login.username_required')),
  password: z.string().min(1, { error: t('auth.login.password_required') }),
}), () => ({ username: get(username), password: get(password) }));
const { errors, hasError } = form;

const { login } = useMainStore();
const route = useRoute();
const { chronicle } = useSigilEvents();

/** Wrong credentials are the only failure about what the user typed. */
const invalidCredentials = computed<boolean>(() => get(failure)?.reason === 'invalid');

const alertTitle = computed<string | undefined>(() => {
  const current = get(failure);
  if (current?.reason === 'unverified')
    return t('auth.login.unverified.title');
  return current?.message;
});

const alertDescription = computed<string | undefined>(() => {
  const current = get(failure);
  if (current?.reason === 'throttled')
    return current.retryAfter ? tryAgainIn(current.retryAfter, t) : undefined;
  if (current?.reason === 'invalid')
    return t('auth.login.alert_error');
  return undefined;
});

onMounted(() => {
  chronicle(SigilEvents.LOGIN_STARTED, {});
});

/**
 * The field's own error when it is empty. After a failed sign in it is the server error, which marks
 * the field without repeating the text: the field's details are hidden then, and the alert shows it.
 */
function fieldMessages(field: 'username' | 'password'): string[] {
  const own = errors(field);
  if (own.length > 0)
    return own;
  const current = get(failure);
  return current && get(invalidCredentials) && get(fieldsMarked) ? [current.message] : [];
}

async function performLogin(): Promise<void> {
  if (get(loading) || !form.validate())
    return;

  set(loading, true);
  const result = await login({
    username: get(username),
    password: get(password),
    captcha: await get(captcha)?.take(),
  });
  set(failure, result);
  set(loading, false);

  if (!result) {
    chronicle(SigilEvents.LOGIN_COMPLETED, {});
    const redirectUrl = getSingleRouteParam(route.query.redirectUrl);
    if (redirectUrl)
      window.location.href = getSafeRedirectUrl(redirectUrl);
    else
      await navigateTo('/home/subscription');
  }
  else {
    // The captcha sent with this attempt is used up
    get(captcha)?.reset();
    chronicle(SigilEvents.LOGIN_FAILED, { reason: FAILED_REASONS[result.reason] });
    set(hadError, true);
    set(fieldsMarked, true);
  }
}
</script>

<template>
  <AuthShell
    :title="t('auth.login.title')"
    :description="t('auth.login.message')"
  >
    <form @submit.prevent="performLogin()">
      <div class="space-y-5">
        <RuiTextField
          id="username"
          v-model="username"
          dense
          autofocus
          :disabled="loading"
          :label="t('auth.login.email_or_username')"
          autocomplete="username"
          :details="hasError('username') ? 'auto' : 'hidden'"
          color="primary"
          :error-messages="fieldMessages('username')"
          @focus="fieldsMarked = false"
        />

        <RuiRevealableTextField
          id="password"
          v-model="password"
          :disabled="loading"
          dense
          :label="t('auth.common.password')"
          autocomplete="current-password"
          :details="hasError('password') ? 'auto' : 'hidden'"
          color="primary"
          :error-messages="fieldMessages('password')"
          @focus="fieldsMarked = false"
        />
      </div>

      <div class="flex justify-end mt-2 mb-6">
        <ButtonLink
          to="/password/recover"
          :disabled="loading"
          inline
          color="primary"
        >
          {{ t('auth.login.forgot_password') }}
        </ButtonLink>
      </div>

      <div class="mb-6 min-h-16">
        <ClientOnly>
          <AltchaWidget ref="captcha" />
        </ClientOnly>
      </div>

      <!-- Grows from zero height so the button below slides down instead of jumping -->
      <div
        class="grid transition-[grid-template-rows,opacity] duration-300 ease-out motion-reduce:transition-none"
        :class="hadError ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'"
        data-testid="login-error"
      >
        <!-- The alert's border sits 1px outside its box; -m-px p-px keeps it inside the clip -->
        <div class="-m-px min-h-0 overflow-hidden p-px">
          <RuiAlert
            v-if="hadError"
            class="mb-6"
            role="alert"
            type="error"
            :title="alertTitle"
            :description="alertDescription"
          >
            <template
              v-if="failure?.reason === 'unverified'"
              #default
            >
              <LoginUnverifiedNotice :message="failure.message" />
            </template>
          </RuiAlert>
        </div>
      </div>

      <RuiButton
        :disabled="loading"
        color="primary"
        :loading="loading"
        class="w-full"
        size="lg"
        type="submit"
      >
        {{ t('auth.login.title') }}
      </RuiButton>
    </form>
    <template #footer>
      {{ t('auth.login.no_account') }}
      <ButtonLink
        :to="{
          path: '/signup',
          query: route.query,
        }"
        inline
        color="primary"
      >
        {{ t('auth.login.create_account') }}
      </ButtonLink>
    </template>
  </AuthShell>
</template>
