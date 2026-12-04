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

test('a copied shop link is pasted onto the list as a named item with its link', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const stamp = Date.now();
  await page.goto('/');
  await page.waitForURL('**/welcome');
  await page.getByLabel('Email').fill(`paste-${stamp}@example.com`);
  await page.getByLabel('Password').fill(password);
  await page.getByLabel('Invite code').fill(inviteCode);
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.waitForURL((url) => url.pathname === '/');

  const link = `https://www.amazon.de/Anker-Powerbank-${stamp}/dp/B0EXAMPLE1?th=1`;
  await page.evaluate((text) => navigator.clipboard.writeText(text), link);
  await page.getByRole('button', { name: 'Paste link' }).click();
  await expect(page.getByLabel('Add an item')).toHaveValue('');
  await page.getByLabel('Add an item').fill(`Anker Powerbank ${stamp}`);
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  const open = page.getByRole('link', { name: `Open the link for Anker Powerbank ${stamp}` });
  await expect(open).toHaveAttribute('href', link);

  // Or type the name first: the suggestions open, and Paste link must still be tappable (not covered).
  const cable = `Ladekabel ${stamp}`;
  await page.getByLabel('Add an item').fill(cable);
  await expect(page.getByRole('listbox', { name: 'Suggestions' })).toBeVisible();
  await page.evaluate((text) => navigator.clipboard.writeText(text), `https://amzn.eu/d/${stamp}`);
  await page.getByRole('button', { name: 'Paste link' }).click();
  await expect(page.getByLabel('Add an item')).toHaveValue(cable);
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByRole('link', { name: `Open the link for ${cable}` })).toHaveAttribute(
    'href',
    `https://amzn.eu/d/${stamp}`,
  );

  // A note, added from the row; it shows under the name on the list and in the shopping view.
  await page.getByRole('button', { name: `Edit Anker Powerbank ${stamp}` }).click();
  await page.getByLabel('Note').fill(`20000 mAh, black ${stamp}`);
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText(`20000 mAh, black ${stamp}`)).toBeVisible();
  await page.getByRole('navigation', { name: 'Main menu' }).getByRole('link', { name: 'Shop' }).click();
  await expect(page.getByText(`20000 mAh, black ${stamp}`)).toBeVisible();
  await expect(open).toHaveAttribute('href', link);
});

test('an item added to the wrong list can be moved to another list', async ({ page }) => {
  const stamp = Date.now();
  await page.goto('/');
  await page.waitForURL('**/welcome');
  await page.getByLabel('Email').fill(`move-${stamp}@example.com`);
  await page.getByLabel('Password').fill(password);
  await page.getByLabel('Invite code').fill(inviteCode);
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.waitForURL((url) => url.pathname === '/');

  const online = `Online ${stamp}`;
  const cable = `HDMI ${stamp}`;
  const picker = page.getByRole('group', { name: 'List', exact: true });

  await picker.getByRole('button', { name: '+ List' }).click();
  await page.getByLabel('New list name').fill(online);
  await page.getByLabel('New list name').press('Enter');
  await expect(picker.getByRole('button', { name: online })).toHaveAttribute('aria-pressed', 'true');

  // Accidentally add the cable on the first list instead of Online.
  await picker.getByRole('button').first().click();
  await page.getByLabel('Add an item').fill(cable);
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByRole('listitem').filter({ hasText: cable })).toBeVisible();

  // Move it to Online from its inline editor, keeping a note along the way.
  await page.getByRole('button', { name: `Edit ${cable}` }).click();
  const editor = page.getByRole('form', { name: `Edit ${cable}` });
  await editor.getByLabel('Note').fill('2 m');
  await editor.getByLabel('List').selectOption({ label: online });
  await editor.getByRole('button', { name: 'Save' }).click();

  await expect(page.getByRole('status')).toContainText(`Moved ${cable} → ${online}`);
  await expect(page.getByRole('listitem').filter({ hasText: cable })).toHaveCount(0);

  await picker.getByRole('button', { name: online }).click();
  const row = page.getByRole('listitem').filter({ hasText: cable });
  await expect(row).toBeVisible();
  await expect(row).toContainText('2 m');
});

test('an item can be renamed inline from the List screen, with validation and collision errors', async ({ page }) => {
  const stamp = Date.now();
  await page.goto('/');
  await page.waitForURL('**/welcome');
  await page.getByLabel('Email').fill(`rename-${stamp}@example.com`);
  await page.getByLabel('Password').fill(password);
  await page.getByLabel('Invite code').fill(inviteCode);
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.waitForURL((url) => url.pathname === '/');

  const typo = `Mlik ${stamp}`;
  const fixed = `Milk ${stamp}`;
  const other = `Bread ${stamp}`;

  await page.getByLabel('Add an item').fill(typo);
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByRole('listitem').filter({ hasText: typo })).toBeVisible();

  await page.getByLabel('Add an item').fill(other);
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByRole('listitem').filter({ hasText: other })).toBeVisible();

  // Open the inline editor: empty name is rejected inline; colliding name surfaces 409 inline.
  await page.getByRole('button', { name: `Edit ${typo}` }).click();
  const editor = page.getByRole('form', { name: `Edit ${typo}` });
  const nameInput = editor.getByLabel('Name');
  await nameInput.fill('   ');
  await editor.getByRole('button', { name: 'Save' }).click();
  await expect(editor.getByRole('alert')).toHaveText('Name cannot be empty');

  await nameInput.fill(other);
  await editor.getByRole('button', { name: 'Save' }).click();
  await expect(editor.getByRole('alert')).toContainText('already belongs to another product');

  // Fix the typo and save: the list updates immediately without leaving the screen.
  await nameInput.fill(fixed);
  await editor.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('listitem').filter({ hasText: fixed })).toBeVisible();
  await expect(page.getByRole('listitem').filter({ hasText: typo })).toHaveCount(0);

  // Reloading keeps the new name.
  await page.reload();
  await expect(page.getByRole('listitem').filter({ hasText: fixed })).toBeVisible();
});
