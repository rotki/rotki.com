<script lang="ts" setup>
import type { ApiResponse } from '@rotki/card-payment-common/schemas/api';
import type { ValidationErrors } from '~/types/common';
import type { SignupAccountPayload, SignupCaptchas, SignupInvoicePayload, SignupPayload } from '~/types/signup';
import { SigilEvents, SignupFailedReasons } from '@rotki/sigil';
import { RuiAlert } from '@rotki/ui-library/components';
import { get, set } from '@vueuse/shared';
import { FetchError } from 'ofetch';
import { onMounted, ref, useTemplateRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { navigateTo, useRoute } from '#app';
import SignupAccount from '~/components/account/signup/SignupAccount.vue';
import SignupAside from '~/components/account/signup/SignupAside.vue';
import SignupInvoiceDetails from '~/components/account/signup/SignupInvoiceDetails.vue';
import SignupSteps from '~/components/account/signup/SignupSteps.vue';
import { useSigilEvents } from '~/composables/chronicling/use-sigil-events';
import { useFetchWithCsrf } from '~/composables/use-fetch-with-csrf';
import { useRedirectUrl } from '~/composables/use-redirect-url';
import { isAltchaRefusal, isRefusedBeforeCaptchas } from '~/utils/api-error-handling';
import { SUPPORT_EMAIL } from '~/utils/constants';
import { nonEmpty } from '~/utils/non-empty';
import { getSingleRouteParam } from '~/utils/query';
import { getSafeRedirectUrl } from '~/utils/redirect';
import { tryAgainIn } from '~/utils/wait-time';

const { t } = useI18n({ useScope: 'global' });
const route = useRoute();

const accountForm = ref<SignupAccountPayload>({
  username: '',
  password: '',
  confirmPassword: '',
  email: '',
});

const invoiceForm = ref<SignupInvoicePayload>({
  firstName: '',
  lastName: '',
  companyName: '',
  vatId: '',
  address1: '',
  address2: '',
  city: '',
  postcode: '',
  country: '',
  newsletterConsent: false,
});

const loading = ref<boolean>(false);
const externalResults = ref<ValidationErrors>({});
const step = ref<number>(1);
/** Why the backend did not create the account, when it is not about a field. */
const failure = ref<string>();
const failureAlert = useTemplateRef<HTMLElement>('failureAlert');
const invoiceDetails = useTemplateRef<InstanceType<typeof SignupInvoiceDetails>>('invoiceDetails');

const { fetchWithCsrf } = useFetchWithCsrf();
const { saveRedirectUrl } = useRedirectUrl();
const { chronicle } = useSigilEvents();

/**
 * Posts the signup, and once more with a new ALTCHA solution if the backend refuses the first one:
 * its challenge usually expired while the form was open. The backend checks the ALTCHA before the
 * reCAPTCHA, so the reCAPTCHA token is still unused then.
 */
async function postSignup(
  payload: SignupPayload,
  { recaptchaToken, altcha }: SignupCaptchas,
  retryAltcha: boolean = true,
): Promise<ApiResponse<boolean, ValidationErrors>> {
  try {
    return await fetchWithCsrf<ApiResponse<boolean, ValidationErrors>>('/webapi/signup/', {
      method: 'POST',
      // Creates the account with a one-time captcha token, so it must not be sent twice.
      retry: false,
      body: {
        captcha: recaptchaToken,
        altcha,
        ...payload,
      },
    });
  }
  catch (error: unknown) {
    if (!retryAltcha || !isAltchaRefusal(error))
      throw error;
    const solution = await get(invoiceDetails)?.retakeAltcha();
    // No new solution (the widget did not load or the solve failed) would only be refused again
    if (!solution)
      throw error;
    return postSignup(payload, { recaptchaToken, altcha: solution }, false);
  }
}

async function signup(captchas: SignupCaptchas): Promise<void> {
  set(loading, true);
  set(failure, undefined);

  const payload: SignupPayload = {
    ...get(accountForm),
    ...get(invoiceForm),
  };

  try {
    const { result, message } = await postSignup(payload, captchas);
    if (result) {
      chronicle(SigilEvents.SIGNUP_COMPLETED, {});
      const redirectUrl = getSingleRouteParam(route.query.redirectUrl);
      if (redirectUrl) {
        const safeUrl = getSafeRedirectUrl(redirectUrl);
        if (safeUrl !== '/home/subscription')
          saveRedirectUrl(payload.username, safeUrl);
      }

      // History state, not the query: the address must not end up in the URL.
      await navigateTo({ path: '/activation', state: { email: payload.email } });
    }
    else if (typeof message === 'object') {
      chronicle(SigilEvents.SIGNUP_FAILED, { reason: SignupFailedReasons.VALIDATION });
      setErrors(message);
    }
    else {
      chronicle(SigilEvents.SIGNUP_FAILED, { reason: SignupFailedReasons.SERVER_ERROR });
      set(failure, t('auth.signup.error.failed'));
    }
  }
  catch (error: unknown) {
    showSignupError(error);
  }
  set(loading, false);
}

function showSignupError(error: unknown): void {
  if (isAltchaRefusal(error)) {
    chronicle(SigilEvents.SIGNUP_FAILED, { reason: SignupFailedReasons.SECURITY_CHECK });
    // The backend's message speaks of "the captcha", but the only captcha in sight is the reCAPTCHA
    set(failure, t('auth.common.security_check_failed', { email: SUPPORT_EMAIL }));
    get(invoiceDetails)?.resetAltcha();
  }
  else if (
    error instanceof FetchError
    && error.status === 400
    && error.data
    && typeof error.data.message === 'object'
  ) {
    chronicle(SigilEvents.SIGNUP_FAILED, { reason: SignupFailedReasons.VALIDATION });
    setErrors(error.data.message);
  }
  else {
    chronicle(SigilEvents.SIGNUP_FAILED, { reason: SignupFailedReasons.SERVER_ERROR });
    set(failure, signupFailureMessage(error));
    if (!isRefusedBeforeCaptchas(error))
      get(invoiceDetails)?.resetCaptchas();
  }
}

/**
 * The backend writes its own message when it refuses a signup it could not take: signups paused
 * (503), the daily verification e-mails used up (429) or the account not saved (400).
 */
function signupFailureMessage(error: unknown): string {
  if (!(error instanceof FetchError) || typeof error.data?.message !== 'string')
    return t('auth.signup.error.failed');
  const message = nonEmpty(error.data.message) ?? t('auth.signup.error.failed');
  const allowedIn: unknown = error.data.allowedIn;
  return typeof allowedIn === 'number' && allowedIn > 0 ? `${message} ${tryAgainIn(allowedIn, t)}` : message;
}

function back(): void {
  set(step, 1);
}

function next(): void {
  set(step, 2);
}

function setErrors(errors: ValidationErrors): void {
  set(externalResults, errors);
  const accountFields = Object.keys(get(accountForm));
  set(step, Object.keys(errors).some(key => accountFields.includes(key)) ? 1 : 2);
}

// The alert sits above the form, far from the submit button the user just pressed.
watch(failure, (message) => {
  if (message)
    get(failureAlert)?.scrollIntoView({ block: 'center' });
}, { flush: 'post' });

onMounted(() => {
  chronicle(SigilEvents.SIGNUP_STARTED, {});
});
</script>

<template>
  <div class="container py-6 md:py-12 lg:py-14">
    <div class="mx-auto max-w-[1040px] flex flex-col lg:flex-row lg:items-start gap-14">
      <SignupAside
        class="hidden lg:block lg:flex-1 lg:min-w-0"
        :step="step"
        :username="accountForm.username"
        :email="accountForm.email"
        @edit="back()"
      />

      <section class="w-full md:mx-auto md:max-w-[500px] lg:mx-0 lg:shrink-0 md:rounded-2xl md:border md:border-default md:bg-white md:p-10 md:shadow-sm">
        <SignupSteps
          class="mb-6 md:mb-8"
          :step="step"
        />

        <div
          v-if="failure"
          ref="failureAlert"
          role="alert"
          class="mb-6 scroll-mt-24"
          data-testid="signup-failure"
        >
          <RuiAlert
            type="error"
            :title="t('auth.signup.error.title')"
          >
            {{ failure }}
          </RuiAlert>
        </div>

        <!-- Kept alive so going back to step 1 keeps step 2's fields and solved captcha. -->
        <KeepAlive>
          <SignupAccount
            v-if="step === 1"
            v-model="accountForm"
            :external-results="externalResults"
            @next="next()"
          />
          <SignupInvoiceDetails
            v-else
            ref="invoiceDetails"
            v-model="invoiceForm"
            :email="accountForm.email"
            :loading="loading"
            :external-results="externalResults"
            @back="back()"
            @finish="signup($event)"
          />
        </KeepAlive>
      </section>
    </div>
  </div>
</template>
