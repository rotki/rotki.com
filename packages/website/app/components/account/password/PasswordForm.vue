<script setup lang="ts">
import { RuiButton, RuiTextField } from '@rotki/ui-library/components';
import { get, set } from '@vueuse/shared';
import { FetchError } from 'ofetch';
import { ref, useTemplateRef } from 'vue';
import { useI18n } from 'vue-i18n';
import { z } from 'zod';
import { navigateTo } from '#app';
import { ClientOnly } from '#components';
import AuthShell from '~/components/account/AuthShell.vue';
import AltchaWidget from '~/components/common/AltchaWidget.client.vue';
import ButtonLink from '~/components/common/ButtonLink.vue';
import FormErrorsAlert from '~/components/common/FormErrorsAlert.vue';
import Recaptcha from '~/components/common/Recaptcha.client.vue';
import { useAltchaSolve } from '~/composables/use-altcha-solve';
import { useFetchWithCsrf } from '~/composables/use-fetch-with-csrf';
import { useFormRules } from '~/composables/use-form-rules';
import { useRecaptcha } from '~/composables/use-recaptcha';
import { type FieldErrors, useZodForm } from '~/composables/use-zod-form';
import { isAltchaRefusal, isRefusedBeforeCaptchas } from '~/utils/api-error-handling';
import { SUPPORT_EMAIL } from '~/utils/constants';
import { useLogger } from '~/utils/use-logger';
import { tryAgainIn } from '~/utils/wait-time';

const { t } = useI18n({ useScope: 'global' });

const emailAddress = ref<string>('');
const loading = ref<boolean>(false);
const altcha = useTemplateRef<InstanceType<typeof AltchaWidget>>('altcha');
const { retake, securityCheckNote, solving, take } = useAltchaSolve(altcha);

const {
  onError,
  onSuccess,
  onExpired,
  recaptchaToken,
  modelCaptchaId,
  resetCaptcha,
} = useRecaptcha();

const { email, required } = useFormRules();

// The e-mail error waits for blur or submit instead of showing on the first keystroke.
const form = useZodForm(
  z.object({ email: email(), captcha: required() }),
  () => ({ email: get(emailAddress), captcha: get(recaptchaToken) }),
  { touchOnChange: false },
);
const { errors, formErrors, hasError, touch } = form;

const logger = useLogger('password-form');
const { fetchWithCsrf } = useFetchWithCsrf();

function setCaptchaId(id: number): void {
  set(modelCaptchaId, id);
}

/**
 * A refused ALTCHA is checked before the reCAPTCHA, so only the ALTCHA solves again and the
 * reCAPTCHA stays ticked. A 429 comes before either check and leaves both as they are. Any other
 * refusal has used up both. A 400 marks the reCAPTCHA (`captcha`); a 429 says when to try again.
 */
function showResetError(error: unknown): void {
  if (isAltchaRefusal(error)) {
    get(altcha)?.reset();
    // The backend's message speaks of "the captcha", but the only captcha in sight is the reCAPTCHA
    form.setExternalErrors({ altcha: [t('auth.common.security_check_failed', { email: SUPPORT_EMAIL })] });
    return;
  }
  if (!isRefusedBeforeCaptchas(error)) {
    resetCaptcha();
    get(altcha)?.reset();
  }
  if (error instanceof FetchError)
    showRefusal(error);
}

/** Puts the backend's reason for a refused request in the form. */
function showRefusal(error: FetchError): void {
  const message: unknown = error.data?.message;
  if (error.status === 400 && message && typeof message === 'object') {
    form.setExternalErrors(message as FieldErrors);
  }
  else if (error.status === 429 && typeof message === 'string') {
    form.setExternalErrors({ request: [`${message}${waitNote(error.data.allowedIn)}`] });
  }
}

function waitNote(allowedIn: unknown): string {
  return typeof allowedIn === 'number' && allowedIn > 0 ? ` ${tryAgainIn(allowedIn, t)}` : '';
}

/**
 * Asks for the reset e-mail, and once more with a new ALTCHA solution if the backend refuses the
 * first one: its challenge usually expired while the form was open. The backend checks the ALTCHA
 * before the reCAPTCHA, so the reCAPTCHA token is still unused then.
 */
async function requestReset(solution: string | undefined, retryAltcha: boolean = true): Promise<void> {
  try {
    await fetchWithCsrf<void>('/webapi/password-reset/request/', {
      method: 'POST',
      body: {
        altcha: solution,
        captcha: get(recaptchaToken),
        email: get(emailAddress),
      },
    });
  }
  catch (error: unknown) {
    if (!retryAltcha || !isAltchaRefusal(error))
      throw error;
    const fresh = await retake();
    // No new solution (the widget did not load or the solve failed) would only be refused again
    if (!fresh)
      throw error;
    await requestReset(fresh, false);
  }
}

async function reset(): Promise<void> {
  if (get(loading) || get(solving) || !form.validate())
    return;

  const solution = await take();
  // The reCAPTCHA token lives two minutes, and expires on its own while the solve runs
  if (!form.validate())
    return;
  set(loading, true);
  try {
    await requestReset(solution);
    // History state, not the query: the address must not end up in the URL.
    await navigateTo({
      path: '/password/send',
      state: { email: get(emailAddress) },
    });
  }
  catch (error: unknown) {
    showResetError(error);
    logger.error(error);
  }
  set(loading, false);
}
</script>

<template>
  <AuthShell
    :title="t('auth.recover_password.title')"
    :description="t('auth.recover_password.message')"
  >
    <form
      class="space-y-6"
      @submit.prevent="reset()"
    >
      <div class="space-y-5">
        <RuiTextField
          id="email"
          v-model="emailAddress"
          dense
          autofocus
          :label="t('auth.common.email')"
          autocomplete="email"
          details="auto"
          :error-messages="errors('email')"
          color="primary"
          @blur="touch('email')"
        />

        <ClientOnly>
          <AltchaWidget
            ref="altcha"
            invisible
          />
          <Recaptcha
            :invalid="hasError('captcha')"
            @error="onError()"
            @expired="onExpired()"
            @success="onSuccess($event)"
            @captcha-id="setCaptchaId($event)"
          />
        </ClientOnly>
      </div>
      <FormErrorsAlert
        class="mb-4"
        :messages="formErrors"
      />
      <p
        class="text-sm text-rui-text-secondary"
        role="status"
        aria-live="polite"
        data-testid="security-check-note"
      >
        <span v-if="securityCheckNote">
          {{ t('auth.common.security_check_running') }}
        </span>
      </p>
      <RuiButton
        color="primary"
        :disabled="loading || solving"
        class="w-full"
        size="lg"
        type="submit"
        :loading="loading || solving"
      >
        {{ t('auth.recover_password.submit') }}
      </RuiButton>
    </form>
    <template #footer>
      {{ t('auth.recover_password.remembered') }}
      <ButtonLink
        to="/login"
        inline
        color="primary"
      >
        {{ t('auth.login.title') }}
      </ButtonLink>
    </template>
  </AuthShell>
</template>
