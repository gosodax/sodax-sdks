import { expect, type Page } from '@playwright/test';

/** Picks `chainName` in the swap card's "From" or "To" chain select. */
export async function selectChain(page: Page, side: 'From' | 'To', chainName: string): Promise<void> {
  await page.getByRole('combobox', { name: side }).click();
  await page.getByRole('option', { name: chainName, exact: true }).click();
}

/** Types the source amount and waits for a non-zero quoted output. */
export async function quote(page: Page, amount: string): Promise<void> {
  await page.getByRole('spinbutton', { name: 'Source amount' }).fill(amount);
  await expect(page.getByRole('spinbutton', { name: 'Quoted amount' })).toHaveValue(/^(?!0(\.0*)?$)\d+(\.\d+)?$/);
}
