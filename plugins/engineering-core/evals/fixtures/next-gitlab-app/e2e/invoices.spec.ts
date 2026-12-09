import { expect, test } from '@playwright/test';

test('creates an invoice', async ({ page }) => {
  await page.goto('/invoices');
  await page.getByLabel('Customer').fill('Example Ltd');
  await page.getByLabel('Amount (cents)').fill('12000');
  await page.getByLabel('Due on').fill('2026-02-01');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('heading', { name: 'New invoice' })).toBeVisible();
});
