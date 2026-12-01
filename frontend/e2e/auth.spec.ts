import { test, expect } from '@playwright/test';

test.describe('Authentication', () => {
  test('signs up, sees the list, logs out and logs in again', async ({ page }) => {
    // A unique email per run, so reruns against the same database don't collide.
    const email = `user-${Date.now()}@example.com`;
    const password = 'password123';
    const inviteCode = 'test-invite-code';
    const greeting = page.getByRole('heading', { name: 'List' });

    // 1. An anonymous visit to / lands on /welcome, in signup mode.
    await page.goto('/');
    await page.waitForURL('**/welcome');
    await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible();

    // 2. Sign up with the invite code.
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password').fill(password);
    await page.getByLabel('Invite code').fill(inviteCode);
    await page.getByRole('button', { name: 'Create account' }).click();

    // 3. The list page is the home screen of the new user.
    await page.waitForURL((url) => url.pathname === '/');
    await expect(greeting).toBeVisible();

    // 4. Log out from Settings.
    await page.getByRole('navigation', { name: 'Main menu' }).getByRole('link', { name: 'Settings' }).click();
    await page.getByRole('button', { name: 'Log out' }).click();
    await page.waitForURL('**/welcome');

    // A logged-out visit to / is sent back to /welcome.
    await page.goto('/');
    await page.waitForURL('**/welcome');

    // 5. Log in again with the same credentials.
    await page.getByRole('button', { name: 'Log in' }).click();
    await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password').fill(password);
    await page.getByRole('button', { name: 'Log in' }).click();

    // 6. Back on the list page, and the session survives a reload.
    await page.waitForURL((url) => url.pathname === '/');
    await expect(greeting).toBeVisible();
    await page.reload();
    await expect(greeting).toBeVisible();
  });
});
