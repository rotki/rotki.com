import { expect, type Page } from '@playwright/test';
import { createChallenge, pbkdf2 } from 'altcha/lib';
import { z } from 'zod';
import { ALTCHA_ERROR, captchaSignature } from '../../support/altcha';
import { installFakeRecaptcha, passCaptcha } from '../../support/recaptcha';
import { completeAccountStep, fillInvoiceStep, waitForSignupForm } from '../../support/signup';
import { test } from '../../support/test';

/** How far behind the backend the browser's clock runs, so the widget's own expiry timer fires late. */
const CLOCK_BEHIND_MS = 120_000;

const SignupBodySchema = z.object({ altcha: z.unknown() });

const PayloadExpirySchema = z.object({ challenge: z.object({ parameters: z.object({ expiresAt: z.number() }) }) });

/** The ALTCHA payload a signup request sent. */
function sentAltcha(body: unknown): unknown {
  return SignupBodySchema.parse(body).altcha;
}

/** The `expiresAt` (unix seconds) of the challenge a payload solved. */
function expiresAt(payload: unknown): number | undefined {
  if (typeof payload !== 'string')
    return undefined;
  const parsed = PayloadExpirySchema.safeParse(JSON.parse(atob(payload)));
  return parsed.success ? parsed.data.challenge.parameters.expiresAt : undefined;
}

/** Serves signup challenges that expire `ttlSeconds` after they are fetched, and counts them. */
async function mockSignupChallenge(page: Page, ttlSeconds: number): Promise<{ count: () => number }> {
  let count = 0;
  await page.route('**/webapi/altcha/challenge/signup/', async (route) => {
    count += 1;
    const challenge = await createChallenge({
      algorithm: 'PBKDF2/SHA-256',
      cost: 1,
      counter: 2,
      deriveKey: pbkdf2.deriveKey,
      expiresAt: Math.floor(Date.now() / 1000) + ttlSeconds,
      hmacSignatureSecret: 'e2e',
    });
    await route.fulfill({ json: challenge });
  });
  return { count: () => count };
}

/** Collects page errors and console errors, which the step must not produce. */
function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error')
      errors.push(message.text());
  });
  return errors;
}

test.describe('signup security check', () => {
  test.beforeEach(async ({ page }) => {
    await page.route('/webapi/countries/', async route => route.fulfill({ json: { result: [{ code: 'CT', name: 'Country' }] } }));
    await installFakeRecaptcha(page);
  });

  test('opens the invoice step without errors', async ({ page }) => {
    const errors = collectErrors(page);
    await mockSignupChallenge(page, 600);
    await page.goto('/signup');
    await waitForSignupForm(page);
    await completeAccountStep(page);
    await expect(page.locator('input#first-name').first()).toBeVisible();
    await expect(page.locator('altcha-widget [data-state]').first()).toHaveAttribute('data-state', 'verified');

    expect(errors.filter(error => error.includes('reset'))).toEqual([]);
  });

  test('resets the security check without errors when the backend refuses it', async ({ page }) => {
    const errors = collectErrors(page);
    const challenges = await mockSignupChallenge(page, 600);
    let requests = 0;
    await page.route('**/webapi/signup/', async (route) => {
      requests += 1;
      await route.fulfill({ status: 400, json: { message: { altcha: [ALTCHA_ERROR] } } });
    });
    await page.goto('/signup');
    await waitForSignupForm(page);
    await completeAccountStep(page);
    await fillInvoiceStep(page, 'Country');
    await passCaptcha(page);
    await page.getByTestId('submit-button').first().click();

    await expect(page.getByRole('alert')).toContainText('security check');
    // The reset solves a new challenge right away, ready for the next click
    await expect.poll(() => challenges.count()).toBeGreaterThan(1);
    // One more try with a new solution, then the message
    expect(requests).toBe(2);
    expect(errors.filter(error => error.includes('reset'))).toEqual([]);
  });

  test('returns to the invoice step without errors after the backend refuses an account field', async ({ page }) => {
    const errors = collectErrors(page);
    const challenges = await mockSignupChallenge(page, 600);
    const sent: unknown[] = [];
    await page.route('**/webapi/signup/', async (route) => {
      sent.push(sentAltcha(route.request().postDataJSON()));
      await route.fulfill(sent.length === 1
        ? { status: 400, json: { message: { username: ['This username is already taken.'] } } }
        : { json: { result: true } });
    });
    await page.goto('/signup');
    await waitForSignupForm(page);
    await completeAccountStep(page);
    await fillInvoiceStep(page, 'Country');
    await passCaptcha(page);
    await page.getByTestId('submit-button').first().click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Create your account');
    await page.locator('input#username').first().fill('other-username');
    await page.getByTestId('next-button').first().click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Invoice details');
    await passCaptcha(page);
    await page.getByTestId('submit-button').first().click();

    await page.waitForURL('**/activation');
    expect(sent).toHaveLength(2);
    expect(sent.every(payload => typeof payload === 'string')).toBe(true);
    expect(captchaSignature(sent[0])).not.toBe(captchaSignature(sent[1]));
    expect(challenges.count()).toBeGreaterThan(1);
    expect(errors.filter(error => error.includes('reset'))).toEqual([]);
  });

  test('leaves the page from the account step without errors', async ({ page }) => {
    const errors = collectErrors(page);
    await mockSignupChallenge(page, 600);
    await page.goto('/signup');
    await waitForSignupForm(page);
    await completeAccountStep(page);
    await expect(page.locator('altcha-widget [data-state]').first()).toHaveAttribute('data-state', 'verified');
    await page.getByTestId('back-button').first().click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Create your account');
    await page.getByRole('banner').getByRole('link', { name: 'Sign in' }).click();
    await page.waitForURL('**/login**');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

    expect(errors.filter(error => error.includes('reset'))).toEqual([]);
  });

  test('signs up after going back to the account step and returning', async ({ page }) => {
    const errors = collectErrors(page);
    await mockSignupChallenge(page, 600);
    const sent: unknown[] = [];
    await page.route('**/webapi/signup/', async (route) => {
      sent.push(sentAltcha(route.request().postDataJSON()));
      await route.fulfill(sent.length === 1
        ? { status: 400, json: { message: { altcha: [ALTCHA_ERROR] } } }
        : { json: { result: true } });
    });
    await page.goto('/signup');
    await waitForSignupForm(page);
    await completeAccountStep(page);
    await fillInvoiceStep(page, 'Country');
    await passCaptcha(page);
    await expect(page.locator('altcha-widget [data-state]').first()).toHaveAttribute('data-state', 'verified');
    // The step is kept alive, so its widget is detached from the page and attached again
    await page.getByTestId('back-button').first().click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Create your account');
    await page.getByTestId('next-button').first().click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Invoice details');
    await page.getByTestId('submit-button').first().click();

    await page.waitForURL('**/activation');
    expect(sent).toHaveLength(2);
    expect(sent.every(payload => typeof payload === 'string')).toBe(true);
    expect(captchaSignature(sent[0])).not.toBe(captchaSignature(sent[1]));
    expect(errors.filter(error => error.includes('reset'))).toEqual([]);
  });

  test('solves a new challenge when the backend finds the held one expired', async ({ page }) => {
    await page.addInitScript((behind) => {
      const now = Date.now.bind(Date);
      Date.now = (): number => now() - behind;
    }, CLOCK_BEHIND_MS);
    await mockSignupChallenge(page, 5);
    const sent: unknown[] = [];
    await page.route('**/webapi/signup/', async (route) => {
      const altcha = sentAltcha(route.request().postDataJSON());
      sent.push(altcha);
      const expiry = expiresAt(altcha);
      if (!expiry || expiry * 1000 < Date.now())
        await route.fulfill({ status: 400, json: { message: { altcha: [ALTCHA_ERROR] } } });
      else
        await route.fulfill({ json: { result: true } });
    });
    await page.goto('/signup');
    await waitForSignupForm(page);
    await completeAccountStep(page);
    await fillInvoiceStep(page, 'Country');
    await passCaptcha(page);
    await expect(page.locator('altcha-widget [data-state]').first()).toHaveAttribute('data-state', 'verified');
    // The challenge expires on the backend's clock, while the widget's timer is two minutes away
    await page.waitForTimeout(6_000);
    await page.getByTestId('submit-button').first().click();

    await page.waitForURL('**/activation');
    expect(sent).toHaveLength(2);
    expect(captchaSignature(sent[0])).not.toBe(captchaSignature(sent[1]));
  });

  test('solves a new challenge before submit when the held one is about to expire', async ({ page }) => {
    const challenges = await mockSignupChallenge(page, 30);
    let sent: unknown;
    await page.route('**/webapi/signup/', async (route) => {
      sent = sentAltcha(route.request().postDataJSON());
      await route.fulfill({ json: { result: true } });
    });
    await page.goto('/signup');
    await waitForSignupForm(page);
    await completeAccountStep(page);
    await fillInvoiceStep(page, 'Country');
    await passCaptcha(page);
    await expect(page.locator('altcha-widget [data-state]').first()).toHaveAttribute('data-state', 'verified');
    const held = challenges.count();
    await page.getByTestId('submit-button').first().click();

    await page.waitForURL('**/activation');
    expect(challenges.count()).toBe(held + 1);
    expect(sent).toEqual(expect.any(String));
  });
});
