import { test, expect, type Browser, type Page } from '@playwright/test';

const inviteCode = 'test-invite-code';
const password = 'password123';

/** Sign up a new household member in a fresh browser context and land on the list. */
async function signUp(browser: Browser, email: string): Promise<Page> {
  const context = await browser.newContext({ locale: 'en-US' });
  const page = await context.newPage();
  await page.goto('/');
  await page.waitForURL('**/welcome');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByLabel('Invite code').fill(inviteCode);
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.waitForURL((url) => url.pathname === '/');
  await expect(page.getByRole('heading', { name: 'List' })).toBeVisible();
  return page;
}

test('an item added by one person appears for the other within about 5 seconds', async ({ browser }) => {
  // Unique per run, so reruns against the same database don't collide.
  const stamp = Date.now();
  const me = await signUp(browser, `list-a-${stamp}@example.com`);
  const partner = await signUp(browser, `list-b-${stamp}@example.com`);
  const item = `Joghurt ${stamp}`;

  await me.getByLabel('Add an item').fill(item);
  await me.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(me.getByRole('status')).toContainText(`Added ${item}`);

  // Polling every 5 s: allow a little more than one interval.
  await expect(partner.getByRole('listitem').filter({ hasText: item })).toBeVisible({ timeout: 8_000 });

  // Removing it on the partner's screen clears it for both.
  await partner.getByRole('button', { name: `Remove ${item}` }).click();
  await expect(partner.getByRole('listitem').filter({ hasText: item })).toHaveCount(0);
  await expect(me.getByRole('listitem').filter({ hasText: item })).toHaveCount(0, { timeout: 8_000 });
});
