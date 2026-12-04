import { test, expect } from '@playwright/test';

const inviteCode = 'test-invite-code';
const password = 'password123';
// A real 2×2 PNG, so the browser can decode, shrink and re-encode it as JPEG.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGM4YaMBRAwQCgAjXgSxbgN+HAAAAABJRU5ErkJggg==',
  'base64',
);

test('a product photo is added on its page and opened from the shopping screen', async ({ page }) => {
  const stamp = Date.now();
  await page.goto('/');
  await page.waitForURL('**/welcome');
  await page.getByLabel('Email').fill(`photo-${stamp}@example.com`);
  await page.getByLabel('Password').fill(password);
  await page.getByLabel('Invite code').fill(inviteCode);
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.waitForURL((url) => url.pathname === '/');

  const soap = `Seife ${stamp}`;
  await page.getByLabel('Add an item').fill(soap);
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByRole('status')).toContainText(soap);

  // At the shelf: from the item on the list straight to its product page.
  await page.getByRole('button', { name: `Edit ${soap}` }).click();
  await page.getByRole('link', { name: 'Product page: photo and names' }).click();
  await page.getByLabel('Take or choose a photo').setInputFiles({ name: 'soap.png', mimeType: 'image/png', buffer: PNG });
  const preview = page.getByRole('img', { name: `Photo of ${soap}` });
  await expect(preview).toBeVisible();
  // Shrunk and re-encoded on the device before upload.
  await expect(preview).toHaveAttribute('src', /^\/api\/photos\/[0-9a-f]{64}\.jpg$/);

  // Back returns to the list it was opened from, not the catalog.
  await page.getByRole('button', { name: '← Back' }).click();
  await expect(page.getByLabel('Add an item')).toBeVisible();

  await page.getByRole('navigation', { name: 'Main menu' }).getByRole('link', { name: 'Shop' }).click();
  await page.getByRole('button', { name: `Show photo of ${soap}` }).click();
  const viewer = page.getByRole('dialog', { name: `Photo of ${soap}` });
  await expect(viewer.getByRole('img')).toBeVisible();
  expect(await viewer.getByRole('img').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(2);
  await viewer.getByRole('button', { name: 'Close' }).click();
  await expect(viewer).toHaveCount(0);
});
