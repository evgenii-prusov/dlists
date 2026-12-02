import { test, expect } from '@playwright/test';

const inviteCode = 'test-invite-code';
const password = 'password123';

test('groceries and online shopping on separate lists, each shopped in its own store', async ({ page }) => {
  const stamp = Date.now();
  await page.goto('/');
  await page.waitForURL('**/welcome');
  await page.getByLabel('Email').fill(`lists-${stamp}@example.com`);
  await page.getByLabel('Password').fill(password);
  await page.getByLabel('Invite code').fill(inviteCode);
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.waitForURL((url) => url.pathname === '/');

  const milk = `Milch ${stamp}`;
  const cable = `USB-Kabel ${stamp}`;
  const online = `Online ${stamp}`;
  const amazon = `Amazon ${stamp}`;
  const picker = page.getByRole('group', { name: 'List', exact: true });

  // The e2e database is shared across runs, so pick the first list by position, not by name.
  await picker.getByRole('button').first().click();
  await page.getByLabel('Add an item').fill(milk);
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByRole('status')).toContainText(`Added ${milk}`);

  await picker.getByRole('button', { name: '+ List' }).click();
  await page.getByLabel('New list name').fill(online);
  await page.getByLabel('New list name').press('Enter');
  await expect(picker.getByRole('button', { name: online })).toHaveAttribute('aria-pressed', 'true');
  await page.getByLabel('Add an item').fill(cable);
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByRole('listitem').filter({ hasText: cable })).toBeVisible();
  await expect(page.getByRole('listitem').filter({ hasText: milk })).toHaveCount(0);

  // Shop the online list at a new "Amazon" store: only its own item shows.
  await page.getByRole('navigation', { name: 'Main menu' }).getByRole('link', { name: 'Shop' }).click();
  await expect(picker.getByRole('button', { name: online })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: '+ Store' }).click();
  await page.getByLabel('New store name').fill(amazon);
  await page.getByLabel('New store name').press('Enter');
  await expect(page.getByText(`Shopping at ${amazon}`)).toBeVisible();
  await expect(page.getByRole('button', { name: `Check off ${milk}` })).toHaveCount(0);
  await page.getByRole('button', { name: `Check off ${cable}` }).click();
  await page.getByRole('button', { name: 'Finish shopping' }).click();
  await expect(page.getByText('Trip saved')).toBeVisible();

  // The groceries list is untouched; the online list remembers Amazon.
  await picker.getByRole('button').first().click();
  await expect(page.getByRole('button', { name: `Check off ${milk}` })).toBeVisible();
  await expect(page.getByText(`Shopping at ${amazon}`)).toHaveCount(0);
  await picker.getByRole('button', { name: online }).click();
  await expect(page.getByText(`Shopping at ${amazon}`)).toBeVisible();
});
