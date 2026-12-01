import { test, expect } from '@playwright/test';

test('merge a duplicate product from its page', async ({ page }) => {
  const stamp = Date.now();
  await page.goto('/');
  await page.waitForURL('**/welcome');
  await page.getByLabel('Email').fill(`merge-${stamp}@example.com`);
  await page.getByLabel('Password').fill('password123');
  await page.getByLabel('Invite code').fill('test-invite-code');
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.waitForURL((url) => url.pathname === '/');

  const keep = `Bread ${stamp}`;
  const twin = `White bread ${stamp}`;
  for (const name of [keep, twin]) {
    await page.getByLabel('Add an item').fill(name);
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(page.getByRole('status')).toContainText(name);
  }

  await page.goto('/catalog');
  await page.getByRole('link', { name: twin }).click();
  await expect(page.getByRole('heading', { name: twin })).toBeVisible();

  await page.getByLabel('Merge into').selectOption({ label: keep });
  await page.getByRole('button', { name: 'Merge', exact: true }).click();
  await page.getByRole('button', { name: 'Yes, merge' }).click();

  // The kept product's page opens, carrying the twin's name as another name.
  await expect(page.getByRole('heading', { name: keep })).toBeVisible();
  await expect(page.getByRole('button', { name: `Remove ${twin}` })).toBeVisible();
  await page.goto('/catalog');
  await expect(page.getByRole('link', { name: twin })).toHaveCount(0);
});
