import { mountSuspended } from '@nuxt/test-utils/runtime';
import { flushPromises } from '@vue/test-utils';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h, ref } from 'vue';
import { server } from '~~/tests/mocks/server';
import PasswordForm from '~/components/account/password/PasswordForm.vue';

const resetCaptcha = vi.fn();
const resetAltcha = vi.fn();
const takeAltcha = vi.fn(async (): Promise<string | undefined> => 'altcha-payload');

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
      resetCaptcha,
    };
  },
}));

/** The ALTCHA widget solves in web workers, which tests don't have. */
const AltchaStub = defineComponent({
  setup(_, { expose }) {
    expose({ reset: resetAltcha, take: takeAltcha });
    return () => h('div');
  },
});

const RESET_URL = `${import.meta.env.BACKEND_URL}/webapi/password-reset/request/`;

const ALTCHA_ERROR = 'The captcha is not valid or has expired. Please try again.';

async function submitResetRequest() {
  const wrapper = await mountSuspended(PasswordForm, {
    global: {
      stubs: {
        AltchaWidget: AltchaStub,
        Recaptcha: true,
      },
    },
  });
  await wrapper.get<HTMLInputElement>('input#email').setValue('user@example.com');
  await wrapper.get('form').trigger('submit');
  return wrapper;
}

describe('password reset request form', () => {
  beforeEach(() => {
    resetAltcha.mockClear();
    resetCaptcha.mockClear();
    takeAltcha.mockClear();
  });

  it('sends the solved ALTCHA as altcha next to the reCAPTCHA token', async () => {
    let requestBody: unknown;
    server.use(
      http.post(RESET_URL, async ({ request }) => {
        requestBody = await request.json();
        return HttpResponse.json({ result: true });
      }),
    );

    await submitResetRequest();

    await vi.waitFor(() => {
      expect(requestBody).toEqual({
        altcha: 'altcha-payload',
        captcha: 'test-token',
        email: 'user@example.com',
      });
    });
  });

  it('says when to try again after too many requests, and keeps both captchas, which it never checked', async () => {
    server.use(
      http.post(RESET_URL, () => HttpResponse.json(
        { allowed_in: 1800, message: 'Too many password reset requests.' },
        { headers: { 'Retry-After': '1800' }, status: 429 },
      )),
    );

    const wrapper = await submitResetRequest();

    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('Too many password reset requests. You can try again in 30 minutes.');
    });
    expect(resetCaptcha).not.toHaveBeenCalled();
    expect(resetAltcha).not.toHaveBeenCalled();
  });

  it('tries once more with a new ALTCHA when the backend refuses the first, keeping the reCAPTCHA token', async () => {
    takeAltcha.mockResolvedValueOnce('expired-payload').mockResolvedValueOnce('fresh-payload');
    const bodies: unknown[] = [];
    server.use(
      http.post(RESET_URL, async ({ request }) => {
        const body = await request.json();
        bodies.push(body);
        return bodies.length === 1
          ? HttpResponse.json({ message: { altcha: [ALTCHA_ERROR] } }, { status: 400 })
          : HttpResponse.json({ result: true });
      }),
    );

    const wrapper = await submitResetRequest();

    await vi.waitFor(() => {
      expect(bodies).toEqual([
        { altcha: 'expired-payload', captcha: 'test-token', email: 'user@example.com' },
        { altcha: 'fresh-payload', captcha: 'test-token', email: 'user@example.com' },
      ]);
    });
    await flushPromises();
    // The refused solution is dropped before the new one is taken
    expect(resetAltcha).toHaveBeenCalledOnce();
    expect(resetAltcha.mock.invocationCallOrder[0]).toBeLessThan(takeAltcha.mock.invocationCallOrder.at(-1) ?? 0);
    expect(resetCaptcha).not.toHaveBeenCalled();
    expect(wrapper.text()).not.toContain('security check in your browser did not finish');
  });

  it('does not send again when no new ALTCHA comes, and names the security check', async () => {
    takeAltcha.mockResolvedValueOnce('expired-payload').mockResolvedValueOnce(undefined);
    let requests = 0;
    server.use(
      http.post(RESET_URL, () => {
        requests += 1;
        return HttpResponse.json({ message: { altcha: [ALTCHA_ERROR] } }, { status: 400 });
      }),
    );

    const wrapper = await submitResetRequest();

    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('The security check in your browser did not finish');
    });
    expect(requests).toBe(1);
  });

  it('names the hidden security check when the ALTCHA is refused twice, and solves only the ALTCHA again', async () => {
    let requests = 0;
    server.use(
      http.post(RESET_URL, () => {
        requests += 1;
        return HttpResponse.json({ message: { altcha: [ALTCHA_ERROR] } }, { status: 400 });
      }),
    );

    const wrapper = await submitResetRequest();

    await vi.waitFor(() => {
      expect(wrapper.text()).toContain(
        'The security check in your browser did not finish. Please try again, and if it keeps failing, contact support@rotki.com.',
      );
    });
    expect(wrapper.text()).not.toContain('captcha');
    // One retry, then the reset that readies a solution for the next click
    expect(requests).toBe(2);
    expect(resetAltcha).toHaveBeenCalledTimes(2);
    // The reCAPTCHA is checked after the ALTCHA, so its token is still good
    expect(resetCaptcha).not.toHaveBeenCalled();
  });

  it('explains a slow security check, and keeps the button busy until it is done', async () => {
    let solve: ((payload: string) => void) | undefined;
    takeAltcha.mockImplementationOnce(async () => new Promise<string>((resolve) => {
      solve = resolve;
    }));
    let requestBody: unknown;
    server.use(
      http.post(RESET_URL, async ({ request }) => {
        requestBody = await request.json();
        return HttpResponse.json({ result: true });
      }),
    );

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const wrapper = await submitResetRequest();
      const note = (): string => wrapper.get('[data-testid="security-check-note"]').text();
      expect(note()).toBe('');
      expect(wrapper.get('button[type="submit"]').attributes('disabled')).toBeDefined();

      await vi.advanceTimersByTimeAsync(2000);
      expect(note()).toContain('Running a quick security check in your browser');
      expect(requestBody).toBeUndefined();

      solve?.('altcha-payload');
      await vi.waitFor(() => {
        expect(requestBody).toEqual({ altcha: 'altcha-payload', captcha: 'test-token', email: 'user@example.com' });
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
    let requests = 0;
    server.use(
      http.post(RESET_URL, () => {
        requests += 1;
        return HttpResponse.json({ result: true });
      }),
    );

    const wrapper = await submitResetRequest();
    recaptcha.expire();
    solve?.('altcha-payload');
    await flushPromises();

    expect(requests).toBe(0);
    // The reCAPTCHA is stubbed, so its marking shows as the prop
    expect(wrapper.findComponent({ name: 'Recaptcha' }).props('invalid')).toBe(true);
  });
});
