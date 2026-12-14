import { expect, type Page } from '@playwright/test';
import { test } from '../../support/test';

/* The Go server under test gets these in playwright.config.ts and serves them in /env.js. The
   Nuxt dev server has no NUXT_PUBLIC_* values for them, so the pages can only know them from there. */
const GOOGLE_CLIENT_ID = 'e2e-google-client';
const MONERIUM_CLIENT_ID = 'e2e-monerium-client';
const MONERIUM_AUTH_BASE_URL = 'https://monerium.e2e.invalid';

/** Clicks the login button and returns the URL the page sends the browser to, without leaving. */
async function authorizeUrl(page: Page, button: string, host: string): Promise<URL> {
  const redirect = page.waitForRequest(request => request.url().startsWith(host));
  await page.route(`${host}/**`, async route => route.fulfill({ status: 204 }));
  await page.getByRole('button', { name: button }).click();
  return new URL((await redirect).url());
}

test.describe('runtime env', () => {
  test('serves the server values as a script', async ({ request }) => {
    const response = await request.get('/env.js');
    expect(response.status()).toBe(200);
    expect(response.headers()['content-type']).toBe('text/javascript; charset=utf-8');
    expect(response.headers()['cache-control']).toBe('no-cache');

    const body = await response.text();
    expect(body).toContain(`"googleClientId":"${GOOGLE_CLIENT_ID}"`);
    expect(body).toContain(`"moneriumAuthBaseUrl":"${MONERIUM_AUTH_BASE_URL}"`);

    const etag = response.headers().etag;
    expect(etag).toBeTruthy();
    const revalidated = await request.get('/env.js', { headers: { 'If-None-Match': etag! } });
    expect(revalidated.status()).toBe(304);
  });

  test('the Monerium login uses the served client and URL', async ({ page }) => {
    await page.goto('/oauth/monerium?mode=docker');
    const url = await authorizeUrl(page, 'Continue with Monerium', MONERIUM_AUTH_BASE_URL);

    expect(url.pathname).toBe('/auth');
    expect(url.searchParams.get('client_id')).toBe(MONERIUM_CLIENT_ID);
  });

  test('the Google login uses the served client', async ({ page }) => {
    await page.goto('/oauth/google?mode=docker');
    const url = await authorizeUrl(page, 'Continue with Google', 'https://accounts.google.com');

    expect(url.searchParams.get('client_id')).toBe(GOOGLE_CLIENT_ID);
  });
});
