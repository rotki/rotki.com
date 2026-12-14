import type { SignupCaptchas, SignupInvoicePayload } from '~/types/signup';
import { mountSuspended } from '@nuxt/test-utils/runtime';
import { flushPromises } from '@vue/test-utils';
import { get, set } from '@vueuse/shared';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import { defineComponent, h, nextTick, ref } from 'vue';
import { z } from 'zod';
import { server } from '~~/tests/mocks/server';
import SignupForm from '~/components/account/signup/SignupForm.vue';
import SignupInvoiceDetails from '~/components/account/signup/SignupInvoiceDetails.vue';

vi.mock('~/composables/chronicling/use-sigil-events', () => ({
  useSigilEvents: () => ({
    chronicle: vi.fn(),
  }),
}));

/** The latest form's reCAPTCHA state, so a test can let the token expire. */
const recaptcha = vi.hoisted(() => ({ expire: (): void => {} }));

vi.mock('~/composables/use-recaptcha', () => ({
  useRecaptcha: () => {
    const recaptchaPassed = ref<boolean>(true);
    const recaptchaToken = ref<string>('test-token');
    recaptcha.expire = () => {
      recaptchaPassed.value = false;
      recaptchaToken.value = '';
    };
    return {
      modelCaptchaId: ref<number>(),
      onError: vi.fn(),
      onExpired: vi.fn(),
      onSuccess: vi.fn(),
      recaptchaPassed,
      recaptchaToken,
      resetCaptcha: vi.fn(),
    };
  },
}));

vi.mock('~/composables/use-redirect-url', () => ({
  useRedirectUrl: () => ({
    saveRedirectUrl: vi.fn(),
  }),
}));

const EMPTY_INVOICE: SignupInvoicePayload = {
  address1: '',
  address2: '',
  city: '',
  companyName: '',
  country: '',
  firstName: '',
  lastName: '',
  newsletterConsent: false,
  postcode: '',
  vatId: '',
};

const FILLED_INVOICE: SignupInvoicePayload = {
  ...EMPTY_INVOICE,
  address1: 'Address first line',
  city: 'City',
  country: 'CT',
  firstName: 'First',
  lastName: 'Last',
  postcode: '11703',
};

const resetAltcha = vi.fn();
const resetCaptchas = vi.fn();
const retakeAltcha = vi.fn(async (): Promise<string | undefined> => 'fresh-payload');

const ALTCHA_ERROR = 'The captcha is not valid or has expired. Please try again.';
const takeAltcha = vi.fn(async (): Promise<string | undefined> => 'altcha-payload');

/** The ALTCHA widget solves in web workers, which tests don't have. */
const AltchaStub = defineComponent({
  setup(_, { expose }) {
    expose({ reset: vi.fn(), take: takeAltcha });
    return () => h('div');
  },
});

/** Mounts the invoice step on its own, with the widgets that need a browser stubbed. */
async function mountInvoiceDetails() {
  return mountSuspended(SignupInvoiceDetails, {
    props: {
      email: 'email@example.com',
      externalResults: {},
      loading: false,
      modelValue: FILLED_INVOICE,
    },
    global: {
      stubs: {
        AltchaWidget: AltchaStub,
        CountrySelect: true,
        Recaptcha: true,
      },
    },
  });
}

const NextStub = defineComponent({
  emits: {
    next: (): boolean => true,
  },
  setup(_, { emit }) {
    return () => h('button', {
      'data-testid': 'next',
      'onClick': () => emit('next'),
    });
  },
});

const InvoiceStub = defineComponent({
  emits: {
    'finish': (_captchas: SignupCaptchas): boolean => true,
    'update:modelValue': (_value: SignupInvoicePayload): boolean => true,
  },
  setup(_, { emit, expose }) {
    expose({ resetAltcha, resetCaptchas, retakeAltcha });
    const newsletterConsent = ref<boolean>(false);

    function updateNewsletterConsent(event: Event): void {
      if (!(event.target instanceof HTMLInputElement))
        return;

      set(newsletterConsent, event.target.checked);
      emit('update:modelValue', { ...EMPTY_INVOICE, newsletterConsent: event.target.checked });
    }

    return () => h('div', [
      h('input', {
        'checked': get(newsletterConsent),
        'data-testid': 'newsletter-consent',
        'onChange': updateNewsletterConsent,
        'type': 'checkbox',
      }),
      h('button', {
        'data-testid': 'finish',
        'onClick': () => emit('finish', { altcha: 'altcha-payload', recaptchaToken: 'test-token' }),
      }),
    ]);
  },
});

async function mountSignupForm() {
  const wrapper = await mountSuspended(SignupForm, {
    global: {
      stubs: {
        SignupAccount: NextStub,
        SignupAside: true,
        SignupInvoiceDetails: InvoiceStub,
      },
    },
  });

  await wrapper.get('[data-testid="next"]').trigger('click');
  await nextTick();

  return wrapper;
}

describe('signup form', () => {
  it.each([
    { checked: false, expected: false },
    { checked: true, expected: true },
  ])('submits newsletter_consent as $expected when checked is $checked', async ({ checked, expected }) => {
    let requestBody: Record<string, unknown> | undefined;
    const { BACKEND_URL } = import.meta.env;

    server.use(
      http.post(`${BACKEND_URL}/webapi/signup/`, async ({ request }) => {
        const body: unknown = await request.json();
        if (typeof body === 'object' && body !== null)
          requestBody = Object.fromEntries(Object.entries(body));
        return HttpResponse.json({ result: false });
      }),
    );

    const wrapper = await mountSignupForm();
    const newsletterConsent = wrapper.get<HTMLInputElement>('[data-testid="newsletter-consent"]');

    expect(newsletterConsent.element.checked).toBe(false);

    await newsletterConsent.setValue(checked);

    await wrapper.get('[data-testid="finish"]').trigger('click');

    await vi.waitFor(() => {
      expect(requestBody).toMatchObject({
        altcha: 'altcha-payload',
        captcha: 'test-token',
        newsletter_consent: expected,
      });
    });
  });

  it('tries once more with a new ALTCHA when the backend refuses the first, keeping the reCAPTCHA token', async () => {
    const { BACKEND_URL } = import.meta.env;
    const bodies: Record<string, unknown>[] = [];
    server.use(
      http.post(`${BACKEND_URL}/webapi/signup/`, async ({ request }) => {
        bodies.push(z.record(z.string(), z.unknown()).parse(await request.json()));
        return bodies.length === 1
          ? HttpResponse.json({ message: { altcha: [ALTCHA_ERROR] } }, { status: 400 })
          : HttpResponse.json({ result: false, message: { username: ['taken'] } });
      }),
    );
    resetAltcha.mockClear();
    resetCaptchas.mockClear();
    retakeAltcha.mockClear();

    const wrapper = await mountSignupForm();
    await wrapper.get('[data-testid="finish"]').trigger('click');

    await vi.waitFor(() => {
      expect(bodies).toHaveLength(2);
    });
    expect(bodies[0]).toMatchObject({ altcha: 'altcha-payload', captcha: 'test-token' });
    expect(bodies[1]).toMatchObject({ altcha: 'fresh-payload', captcha: 'test-token' });
    expect(retakeAltcha).toHaveBeenCalledOnce();
    await flushPromises();
    expect(wrapper.find('[data-testid="signup-failure"]').exists()).toBe(false);
  });

  it('does not send again when no new ALTCHA comes, and names the security check', async () => {
    const { BACKEND_URL } = import.meta.env;
    let requests = 0;
    server.use(
      http.post(`${BACKEND_URL}/webapi/signup/`, () => {
        requests += 1;
        return HttpResponse.json({ message: { altcha: [ALTCHA_ERROR] } }, { status: 400 });
      }),
    );
    retakeAltcha.mockResolvedValueOnce(undefined);

    const wrapper = await mountSignupForm();
    await wrapper.get('[data-testid="finish"]').trigger('click');

    await vi.waitFor(() => {
      expect(wrapper.find('[data-testid="signup-failure"]').text()).toContain('The security check in your browser did not finish');
    });
    expect(requests).toBe(1);
  });

  it('names the hidden security check when the backend refuses the ALTCHA twice, and solves only the ALTCHA again', async () => {
    const { BACKEND_URL } = import.meta.env;
    let requests = 0;
    server.use(
      http.post(`${BACKEND_URL}/webapi/signup/`, () => {
        requests += 1;
        return HttpResponse.json({ message: { altcha: [ALTCHA_ERROR] } }, { status: 400 });
      }),
    );
    resetAltcha.mockClear();
    resetCaptchas.mockClear();
    retakeAltcha.mockClear();

    const wrapper = await mountSignupForm();
    await wrapper.get('[data-testid="finish"]').trigger('click');

    await vi.waitFor(() => {
      expect(wrapper.find('[data-testid="signup-failure"]').text()).toContain('The security check in your browser did not finish. Please try again, and if it keeps failing, contact support@rotki.com.');
    });
    expect(wrapper.find('[data-testid="signup-failure"]').text()).not.toContain('captcha');
    // One retry, then the reset that readies a solution for the next click
    expect(requests).toBe(2);
    expect(retakeAltcha).toHaveBeenCalledOnce();
    // The reCAPTCHA is checked after the ALTCHA, so its token is still good
    expect(resetAltcha).toHaveBeenCalledOnce();
    expect(resetCaptchas).not.toHaveBeenCalled();
  });
});

describe('signup form when the backend cannot take the signup', () => {
  it.each([
    // Paused signups and rate limits answer before either captcha is checked, so both stay solved
    { status: 503, body: { message: 'New signups are temporarily paused. Please try again later.' }, resets: 0 },
    { status: 429, body: { allowed_in: 600, message: 'Verification emails are at capacity. Please try again later.' }, resets: 0 },
    { status: 400, body: { message: 'Failed to create account. Contact support at info@rotki.com to get more information' }, resets: 1 },
  ])('shows the backend message of a $status, asking once', async ({ status, body, resets }) => {
    resetCaptchas.mockClear();
    let requests = 0;
    const { BACKEND_URL } = import.meta.env;
    server.use(
      http.post(`${BACKEND_URL}/webapi/signup/`, () => {
        requests += 1;
        return HttpResponse.json(body, { status });
      }),
    );

    const wrapper = await mountSignupForm();
    await wrapper.get('[data-testid="finish"]').trigger('click');

    await vi.waitFor(() => {
      expect(wrapper.find('[data-testid="signup-failure"]').text()).toContain(body.message);
    });
    expect(requests).toBe(1);
    expect(resetCaptchas).toHaveBeenCalledTimes(resets);
  });

  it('uses its own copy when the backend answers without creating the account or naming a field', async () => {
    const { BACKEND_URL } = import.meta.env;
    server.use(
      http.post(`${BACKEND_URL}/webapi/signup/`, () => HttpResponse.json({ result: false })),
    );

    const wrapper = await mountSignupForm();
    await wrapper.get('[data-testid="finish"]').trigger('click');

    await vi.waitFor(() => {
      expect(wrapper.find('[data-testid="signup-failure"]').text()).toContain('We could not create your account. Please try again later.');
    });
  });

  it('uses its own copy for an error page that is not JSON', async () => {
    const { BACKEND_URL } = import.meta.env;
    server.use(
      http.post(`${BACKEND_URL}/webapi/signup/`, () => new HttpResponse('<h1>Service Unavailable</h1>', { headers: { 'Content-Type': 'text/html' }, status: 503 })),
    );

    const wrapper = await mountSignupForm();
    await wrapper.get('[data-testid="finish"]').trigger('click');

    await vi.waitFor(() => {
      expect(wrapper.find('[data-testid="signup-failure"]').text()).toContain('We could not create your account. Please try again later.');
    });
  });
});

describe('signup invoice details', () => {
  it('keeps signup available when newsletter consent is unchecked', async () => {
    const wrapper = await mountInvoiceDetails();

    const newsletterConsent = wrapper.get<HTMLInputElement>('#newsletter-consent');

    expect(newsletterConsent.element.checked).toBe(false);

    await wrapper.get<HTMLInputElement>('#tos').setValue(true);
    await wrapper.get('form').trigger('submit');

    await vi.waitFor(() => {
      expect(wrapper.emitted('finish')).toEqual([[{ altcha: 'altcha-payload', recaptchaToken: 'test-token' }]]);
    });
  });

  it('explains a submit that waits for the security check', async () => {
    let solve: ((payload: string) => void) | undefined;
    takeAltcha.mockImplementationOnce(async () => new Promise<string>((resolve) => {
      solve = resolve;
    }));
    const wrapper = await mountInvoiceDetails();
    const note = (): string => wrapper.get('[data-testid="security-check-note"]').text();

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      await wrapper.get<HTMLInputElement>('#tos').setValue(true);
      await wrapper.get('form').trigger('submit');
      expect(note()).toBe('');

      await vi.advanceTimersByTimeAsync(2000);
      expect(note()).toContain('Running a quick security check in your browser');

      solve?.('altcha-payload');
      await vi.waitFor(() => {
        expect(wrapper.emitted('finish')).toEqual([[{ altcha: 'altcha-payload', recaptchaToken: 'test-token' }]]);
      });
      expect(note()).toBe('');
    }
    finally {
      vi.useRealTimers();
    }
  });

  it('does not send a reCAPTCHA token that expired while the security check ran', async () => {
    let solve: ((payload: string) => void) | undefined;
    takeAltcha.mockImplementationOnce(async () => new Promise<string>((resolve) => {
      solve = resolve;
    }));
    const wrapper = await mountInvoiceDetails();

    await wrapper.get<HTMLInputElement>('#tos').setValue(true);
    await wrapper.get('form').trigger('submit');
    recaptcha.expire();
    solve?.('altcha-payload');
    await flushPromises();

    expect(wrapper.emitted('finish')).toBeUndefined();
  });

  it('does not submit until the terms are accepted', async () => {
    const wrapper = await mountInvoiceDetails();

    await wrapper.get('form').trigger('submit');

    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('Accept the terms to create your account.');
    });
    expect(wrapper.emitted('finish')).toBeUndefined();
  });
});
