import { expect, type Locator, type Page } from '@playwright/test';
import { ALTCHA_ERROR, captchaSignature, mockAltchaChallenge } from '../../support/altcha';
import { defaultAccount } from '../../support/backend-data';
import { waitForHydration } from '../../support/hydration';
import { FAKE_CAPTCHA_TOKEN, installFakeRecaptcha, passCaptcha } from '../../support/recaptcha';
import { test } from '../../support/test';

async function mockSignedOut(page: Page): Promise<void> {
  await page.route('**/webapi/csrf/**', async route => route.fulfill({ json: { detail: 'CSRF cookie set' } }));
  await page.route('**/webapi/account/', async route => route.fulfill({ status: 401, json: { message: 'Not authenticated' } }));
  await mockAltchaChallenge(page);
}

/** The page content without the site header, which has its own "Sign in" link. */
function main(page: Page): Locator {
  return page.getByRole('main');
}

function heading(page: Page, name: string): Locator {
  return main(page).getByRole('heading', { level: 1, name });
}

test.beforeEach(async ({ page }) => {
  await mockSignedOut(page);
});

test.describe('sign in', () => {
  test('shows the form with links to recovery and signup', async ({ page }) => {
    await page.goto('/login');

    await expect(heading(page, 'Sign in')).toBeVisible();
    await expect(page).toHaveTitle(/^Sign in/);
    await expect(main(page).getByRole('link', { name: 'Forgot password?' })).toHaveAttribute('href', '/password/recover');
    await expect(main(page).getByRole('link', { name: 'Create one' })).toHaveAttribute('href', /^\/signup/);
  });

  test('says what is missing instead of sending an empty form', async ({ page }) => {
    let requests = 0;
    await page.route('**/webapi/login/', async (route) => {
      requests++;
      await route.fulfill({ status: 400, json: { message: 'x' } });
    });
    await page.goto('/login');
    await waitForHydration(page);

    await main(page).getByRole('button', { name: 'Sign in' }).click();

    await expect(main(page).getByText('Enter your e-mail or username.')).toBeVisible();
    await expect(main(page).getByText('Enter your password.')).toBeVisible();
    expect(requests).toBe(0);
  });

  test('sends one request on Enter and shows the error once, with the note about app accounts', async ({ page }) => {
    let requests = 0;
    await page.route('**/webapi/login/', async (route) => {
      requests++;
      await route.fulfill({ status: 400, json: { message: 'Unable to log in with provided credentials.' } });
    });
    await page.goto('/login');
    await waitForHydration(page);

    await page.locator('input#username').first().fill('testuser');
    await page.locator('input#password').first().fill('wrong-password');
    await page.locator('input#password').first().press('Enter');

    const alert = main(page).getByRole('alert');
    await expect(alert).toContainText('Unable to log in with provided credentials.');
    await expect(alert).toContainText('separate from the user you created in the rotki app');
    await expect(main(page).getByText('Unable to log in with provided credentials.')).toHaveCount(1);
    await expect(page.locator('input#username').first()).toHaveAttribute('aria-invalid', 'true');
    expect(requests).toBe(1);
    expect(new URL(page.url()).pathname).toBe('/login');
  });

  test('asks an unverified account to verify, without blaming the credentials', async ({ page }) => {
    await page.route('**/webapi/login/', async route => route.fulfill({ status: 403, json: { message: 'Verify your email address before signing in.' } }));
    await page.goto('/login');
    await waitForHydration(page);

    await page.locator('input#username').first().fill('testuser');
    await page.locator('input#password').first().fill('right-password');
    await page.locator('input#password').first().press('Enter');

    const alert = main(page).getByRole('alert');
    await expect(alert).toContainText('Verify your e-mail address');
    await expect(alert).toContainText('Verify your email address before signing in.');
    await expect(alert).toContainText('If your verification link has expired or never arrived, contact support@rotki.com.');
    await expect(alert.getByRole('link', { name: 'support@rotki.com' })).toHaveAttribute('href', 'mailto:support@rotki.com');
    await expect(main(page).getByText('separate from the user you created in the rotki app')).toHaveCount(0);
    await expect(page.locator('input#username').first()).not.toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('input#password').first()).not.toHaveAttribute('aria-invalid', 'true');
    expect(new URL(page.url()).pathname).toBe('/login');
  });

  test('says when to try again after too many attempts', async ({ page }) => {
    await page.route('**/webapi/login/', async route => route.fulfill({
      headers: { 'Retry-After': '900' },
      json: { message: 'Too many login attempts. Please try again later.' },
      status: 429,
    }));
    await page.goto('/login');
    await waitForHydration(page);

    await page.locator('input#username').first().fill('testuser');
    await page.locator('input#password').first().fill('any-password');
    await page.locator('input#password').first().press('Enter');

    const alert = main(page).getByRole('alert');
    await expect(alert).toContainText('Too many login attempts. Please try again later.');
    await expect(alert).toContainText('You can try again in 15 minutes.');
    await expect(main(page).getByText('separate from the user you created in the rotki app')).toHaveCount(0);
    await expect(page.locator('input#username').first()).not.toHaveAttribute('aria-invalid', 'true');
  });

  test('keeps the error in place when the user goes back to a field', async ({ page }) => {
    await page.route('**/webapi/login/', async route => route.fulfill({ status: 400, json: { message: 'Unable to log in with provided credentials.' } }));
    await page.goto('/login');
    await waitForHydration(page);

    const username = page.locator('input#username').first();
    const password = page.locator('input#password').first();
    await username.fill('testuser');
    await password.fill('wrong-password');
    await password.press('Enter');

    const alert = main(page).getByRole('alert');
    await expect(alert).toContainText('Unable to log in with provided credentials.');
    await page.getByTestId('login-error').evaluate(async el => Promise.all(el.getAnimations().map(async animation => animation.finished)));
    const submit = main(page).getByRole('button', { name: 'Sign in' });
    const before = await submit.boundingBox();

    await password.focus();

    await expect(username).not.toHaveAttribute('aria-invalid', 'true');
    await expect(alert).toContainText('Unable to log in with provided credentials.');
    expect(await submit.boundingBox()).toEqual(before);
  });

  test('sends a solved captcha without a click, and a new one for each attempt', async ({ page }) => {
    const signatures: (string | undefined)[] = [];
    await page.route('**/webapi/login/', async (route) => {
      signatures.push(captchaSignature(route.request().postDataJSON().captcha));
      await route.fulfill({ status: 400, json: { message: 'Unable to log in with provided credentials.' } });
    });
    await page.goto('/login');
    await waitForHydration(page);

    const password = page.locator('input#password').first();
    await page.locator('input#username').first().fill('testuser');
    await password.fill('wrong-password');
    await password.press('Enter');
    await expect(main(page).getByRole('alert')).toContainText('Unable to log in with provided credentials.');
    await password.press('Enter');

    await expect.poll(() => signatures.length).toBe(2);
    expect(signatures[0]).toBeTruthy();
    expect(signatures[1]).toBeTruthy();
    expect(signatures[1]).not.toBe(signatures[0]);
  });

  test('solves the captcha when the username field has focus before the widget loads', async ({ page }) => {
    await page.goto('/login');

    // The autofocused field gets focus before altcha loads, so altcha's own focus trigger never sees it
    await expect(page.locator('altcha-widget').getByText('Verified')).toBeVisible();
  });

  test('solves the captcha before submit when a password manager fills the form', async ({ page }) => {
    await page.route('**/webapi/login/', async route => route.fulfill({ status: 400, json: { message: 'Unable to log in with provided credentials.' } }));
    await page.goto('/login');
    await waitForHydration(page);

    // A failed attempt resets the widget while focus stays in the password field
    const widget = page.locator('altcha-widget');
    await page.locator('input#username').first().fill('testuser');
    await page.locator('input#password').first().fill('wrong-password');
    await page.locator('input#password').first().press('Enter');
    await expect(main(page).getByRole('alert')).toContainText('Unable to log in with provided credentials.');
    await expect(widget.getByText('I’m not a robot')).toBeVisible();

    // Autofill sets the values and fires input and change, without moving focus
    await page.evaluate(() => {
      for (const [id, value] of [['username', 'testuser'], ['password', 'p455w0rD']] as const) {
        const input = document.querySelector<HTMLInputElement>(`input#${id}`);
        if (!input)
          continue;
        input.value = value;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });

    await expect(widget.getByText('Verified')).toBeVisible();
  });

  test('shows the captcha as verified while signing in, and a new one after a failure', async ({ page }) => {
    let answer: (() => void) | undefined;
    await page.route('**/webapi/login/', async (route) => {
      await new Promise<void>((resolve) => {
        answer = resolve;
      });
      await route.fulfill({ status: 400, json: { message: 'Unable to log in with provided credentials.' } });
    });
    await page.goto('/login');
    await waitForHydration(page);

    const widget = page.locator('altcha-widget');
    await page.locator('input#username').first().fill('testuser');
    await page.locator('input#password').first().fill('wrong-password');
    await expect(widget.getByText('Verified')).toBeVisible();
    await main(page).getByRole('button', { name: 'Sign in' }).click();

    await expect.poll(() => answer).toBeDefined();
    await expect(widget.getByText('Verified')).toBeVisible();
    answer?.();

    await expect(main(page).getByRole('alert')).toContainText('Unable to log in with provided credentials.');
    await expect(widget.getByText('I’m not a robot')).toBeVisible();
  });

  test('shows the error when the backend rejects the captcha', async ({ page }) => {
    await page.route('**/webapi/login/', async route => route.fulfill({ status: 400, json: { message: { captcha: [ALTCHA_ERROR] } } }));
    await page.goto('/login');
    await waitForHydration(page);

    await page.locator('input#username').first().fill('testuser');
    await page.locator('input#password').first().fill('p455w0rD');
    await main(page).getByRole('button', { name: 'Sign in' }).click();

    await expect(main(page).getByRole('alert')).toContainText(ALTCHA_ERROR);
  });

  test('goes to the subscription page after signing in', async ({ page }) => {
    let signedIn = false;
    await page.route('**/webapi/login/', async (route) => {
      signedIn = true;
      await route.fulfill({ json: { result: true } });
    });
    await page.route('**/webapi/account/', async route => signedIn
      ? route.fulfill({ json: { result: defaultAccount() } })
      : route.fulfill({ status: 401, json: { message: 'Not authenticated' } }));
    await page.goto('/login');
    await waitForHydration(page);

    await page.locator('input#username').first().fill('testuser');
    await page.locator('input#password').first().fill('p455w0rD');
    await main(page).getByRole('button', { name: 'Sign in' }).click();

    await page.waitForURL('**/home/subscription');
  });

  /* The app and the docs link to these pages; a signed-out visitor signs in and lands where the link
     pointed, old card paths included through their 301. */
  for (const [path, landing] of [
    ['/home/devices', '/home/devices'],
    ['/home/saved-cards', '/home/billing'],
    ['/home/email-preferences', '/home/account-details'],
    ['/home/subscription?utm_source=rotki_app', '/home/subscription?utm_source=rotki_app'],
  ] as const) {
    test(`returns to ${landing} after signing in from ${path}`, async ({ page }) => {
      let signedIn = false;
      await page.route('**/webapi/login/', async (route) => {
        signedIn = true;
        await route.fulfill({ json: { result: true } });
      });
      await page.route('**/webapi/account/', async route => signedIn
        ? route.fulfill({ json: { result: defaultAccount() } })
        : route.fulfill({ status: 401, json: { message: 'Not authenticated' } }));
      await page.goto(path);
      await page.waitForURL('**/login**');
      await waitForHydration(page);

      await page.locator('input#username').first().fill('testuser');
      await page.locator('input#password').first().fill('p455w0rD');
      await main(page).getByRole('button', { name: 'Sign in' }).click();

      await page.waitForURL(url => `${url.pathname}${url.search}` === landing);
    });
  }
});

test.describe('password recovery', () => {
  test('asks for the e-mail address', async ({ page }) => {
    await page.goto('/password/recover');

    await expect(heading(page, 'Reset your password')).toBeVisible();
    await expect(main(page).getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/login');
    await waitForHydration(page);

    await page.locator('input#email').first().fill('not-an-address');
    await main(page).getByRole('button', { name: 'Send reset link' }).click();
    await expect(main(page).getByText('Enter a valid e-mail address.')).toBeVisible();
  });

  test('sends the reset link and names the address on the next page', async ({ page }) => {
    let requestBody: unknown;
    await installFakeRecaptcha(page);
    await page.route('**/webapi/password-reset/request/', async (route) => {
      requestBody = route.request().postDataJSON();
      await route.fulfill({ json: {} });
    });
    await page.goto('/password/recover');
    await waitForHydration(page);

    await page.locator('input#email').first().fill('someone@example.com');
    await passCaptcha(page);
    await main(page).getByRole('button', { name: 'Send reset link' }).click();

    await page.waitForURL('**/password/send');
    await expect(page.getByTestId('sent-to')).toHaveText('someone@example.com');
    // The hidden ALTCHA solves the mock's challenge by itself
    expect(requestBody).toEqual({ altcha: expect.any(String), captcha: FAKE_CAPTCHA_TOKEN, email: 'someone@example.com' });
  });

  test('lets the user retry after the backend rejects the captcha', async ({ page }) => {
    let requests = 0;
    await installFakeRecaptcha(page);
    await page.route('**/webapi/password-reset/request/', async (route) => {
      requests++;
      if (requests === 1)
        await route.fulfill({ status: 400, json: { message: { captcha: ['Captcha verification failed'] } } });
      else
        await route.fulfill({ json: {} });
    });
    await page.goto('/password/recover');
    await waitForHydration(page);

    const send = main(page).getByRole('button', { name: 'Send reset link' });
    await page.locator('input#email').first().fill('someone@example.com');
    await passCaptcha(page);
    await send.click();
    await expect.poll(() => requests).toBe(1);
    await expect(page.getByTestId('fake-captcha')).toHaveText('Pass captcha');
    expect(new URL(page.url()).pathname).toBe('/password/recover');

    await passCaptcha(page);
    await send.click();

    await page.waitForURL('**/password/send');
    expect(requests).toBe(2);
  });

  test('confirms the link was sent and offers a new one', async ({ page }) => {
    await page.goto('/password/send');

    await expect(heading(page, 'Check your inbox')).toBeVisible();
    await expect(page.getByTestId('sent-to')).toHaveText('the e-mail address of your account');
    await expect(main(page).getByRole('link', { name: 'request a new link' })).toHaveAttribute('href', '/password/recover');
    await expect(main(page).getByRole('link', { name: 'Back to sign in' })).toHaveAttribute('href', '/login');
  });

  test('names the address the recovery form left in history state', async ({ page }) => {
    await page.addInitScript(() => history.replaceState({ ...history.state, email: 'someone@example.com' }, ''));
    await page.goto('/password/send');

    await expect(page.getByTestId('sent-to')).toHaveText('someone@example.com');
    expect(page.url()).not.toContain('someone');
  });

  test('shows the pending activation notice with a way to get a new link', async ({ page }) => {
    await page.goto('/activation');

    await expect(heading(page, 'Check your inbox')).toBeVisible();
    await expect(page.getByTestId('sent-to')).toHaveText('the e-mail address you signed up with');
    await expect(main(page)).toContainText('sign in to send a new link');
    await expect(main(page).getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/login');
  });
});

/* The Python backend's e-mails link to these paths (rotkehlchen-web templates and portal_url). Their
   shape must not change: already-sent e-mails keep pointing at them. */
test.describe('links sent by e-mail', () => {
  test('password reset link opens the new password form and submits it', async ({ page }) => {
    let confirmBody: Record<string, unknown> | undefined;
    await page.route('**/webapi/password-reset/validate/', async route => route.fulfill({ json: {} }));
    await page.route('**/webapi/password-reset/confirm/', async (route) => {
      confirmBody = route.request().postDataJSON();
      await route.fulfill({ json: {} });
    });
    await page.goto('/password/reset/MQ/abc-123');

    await expect(heading(page, 'Set a new password')).toBeVisible();
    await expect(page.locator('input#password').first()).toHaveAttribute('autocomplete', 'new-password');
    await page.locator('input#password').first().fill('n3wP4ssword');
    await page.locator('input#password-confirmation').first().fill('n3wP4ssword');
    await page.locator('input#password-confirmation').first().press('Enter');

    await page.waitForURL('**/password/changed');
    await expect(heading(page, 'Password changed')).toBeVisible();
    await expect(main(page).getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/login');
    expect(confirmBody).toMatchObject({ uid: 'MQ', token: 'abc-123', password: 'n3wP4ssword' });
  });

  test('password reset shows a password the backend rejects under the rules', async ({ page }) => {
    await page.route('**/webapi/password-reset/validate/', async route => route.fulfill({ json: {} }));
    await page.route('**/webapi/password-reset/confirm/', async route => route.fulfill({
      status: 400,
      json: { message: { password: ['This password is too common.'] } },
    }));
    await page.goto('/password/reset/MQ/abc-123');
    await expect(heading(page, 'Set a new password')).toBeVisible();

    await page.locator('input#password').first().fill('password123');
    await page.locator('input#password-confirmation').first().fill('password123');
    await page.locator('input#password-confirmation').first().press('Enter');

    await expect(main(page).getByText('This password is too common.')).toBeVisible();
    await expect(page.locator('input#password').first()).toHaveAttribute('aria-invalid', 'true');
    expect(new URL(page.url()).pathname).toBe('/password/reset/MQ/abc-123');

    await page.locator('input#password').first().fill('n3wP4ssword-x');
    await expect(main(page).getByText('This password is too common.')).toHaveCount(0);
  });

  test('expired password reset link offers a new one', async ({ page }) => {
    await page.route('**/webapi/password-reset/validate/', async route => route.fulfill({ status: 404, json: {} }));
    await page.goto('/password/reset/MQ/expired');

    await expect(heading(page, 'This reset link is not valid')).toBeVisible();
    await expect(main(page).getByRole('link', { name: 'Request a new link' })).toHaveAttribute('href', '/password/recover');
  });

  test('activation link with a trailing slash activates the account', async ({ page }) => {
    let activated = '';
    await page.route('**/webapi/activate/**', async (route) => {
      activated = new URL(route.request().url()).pathname;
      await route.fulfill({ json: { result: true } });
    });
    await page.route('**/webapi/account/', async route => route.fulfill({ json: { result: defaultAccount() } }));
    await page.goto('/activate/MQ/abc-123/');

    await expect(heading(page, 'Welcome to rotki')).toBeVisible();
    await expect(main(page).getByRole('link', { name: 'Go to your account' })).toHaveAttribute('href', '/home/subscription');
    expect(activated).toBe('/webapi/activate/MQ/abc-123/');
  });

  test('invalid activation link points to sign in', async ({ page }) => {
    await page.route('**/webapi/activate/**', async route => route.fulfill({ status: 404, json: {} }));
    await page.goto('/activate/MQ/used-token/');

    await expect(heading(page, 'This activation link is not valid')).toBeVisible();
    await expect(main(page).getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/login');
  });

  for (const [path, landing] of [
    ['/home', '/home/subscription'],
    ['/home/saved-cards', '/home/billing'],
    ['/home/payment-methods', '/home/billing'],
  ] as const) {
    test(`${path} asks a signed-out visitor to sign in`, async ({ page }) => {
      await page.goto(path);

      await page.waitForURL('**/login**');
      await expect(heading(page, 'Sign in')).toBeVisible();
      expect(new URL(page.url()).searchParams.get('redirectUrl')).toContain(landing);
    });
  }
});
