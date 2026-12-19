import { expect, test } from '@playwright/test';

test('loads the swap page without an uncaught error', async ({ page }) => {
  const errors: string[] = [];
  const crashed = new Promise<void>(resolve =>
    page.on('pageerror', error => {
      errors.push(error.message);
      resolve();
    }),
  );
  await page.goto('/swaps-sdk');
  const loaded = page.getByRole('button', { name: 'Connect source wallet' }).waitFor({ timeout: 60_000 });
  await Promise.race([crashed, loaded]);
  expect(errors).toEqual([]);
});
