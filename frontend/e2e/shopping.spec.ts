import { test, expect } from '@playwright/test';

const inviteCode = 'test-invite-code';
const password = 'password123';

test('add, check off, and finish a shopping trip', async ({ page }) => {
  const stamp = Date.now();
  await page.goto('/');
  await page.waitForURL('**/welcome');
  await page.getByLabel('Email').fill(`shop-${stamp}@example.com`);
  await page.getByLabel('Password').fill(password);
  await page.getByLabel('Invite code').fill(inviteCode);
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.waitForURL((url) => url.pathname === '/');

  const bread = `Brot ${stamp}`;
  const tea = `Tee ${stamp}`;
  for (const name of [bread, tea]) {
    await page.getByLabel('Add an item').fill(name);
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(page.getByRole('status')).toContainText(`Added ${name}`);
  }

  await page.getByRole('navigation', { name: 'Main menu' }).getByRole('link', { name: 'Shop' }).click();
  await expect(page.getByRole('button', { name: 'Start shopping' })).toBeVisible();

  await page.getByRole('button', { name: `Check off ${bread}` }).click();
  await expect(page.getByRole('button', { name: 'Finish shopping' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'In the cart' })).toContainText(bread);

  await page.getByRole('button', { name: 'Finish shopping' }).click();
  await expect(page.getByText('Trip saved')).toBeVisible();
  // The e2e database is shared across runs, so other leftover items may be on the list: match the wording.
  await expect(page.getByText(/unchecked items? stays? on the list|unchecked items? stay on the list/)).toBeVisible();

  // The saved trip is on the Trips page, with the item that was bought.
  await page.getByRole('link', { name: 'See it in Trips' }).click();
  await expect(page.getByRole('heading', { name: 'Trips' })).toBeVisible();
  await page.getByRole('button', { name: /EDEKA/ }).first().click();
  await expect(page.getByText(bread)).toBeVisible();

  // The unchecked item is still on the list.
  await page.getByRole('navigation', { name: 'Main menu' }).getByRole('link', { name: 'List' }).click();
  await expect(page.getByRole('listitem').filter({ hasText: tea })).toBeVisible();
  await expect(page.getByRole('listitem').filter({ hasText: bread })).toHaveCount(0);
});
