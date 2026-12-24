import { expect, type Page } from '@playwright/test';

/** Opens the swap page and connects the dev wallet through the wallet modal; returns its address. */
export async function connectDevWallet(page: Page): Promise<string> {
  await page.goto('/swaps-sdk');
  await page.getByRole('button', { name: 'Connect source wallet' }).click();
  const devWallet = page.getByRole('button', { name: 'Connect SODAX Dev Wallet' });
  await expect(
    devWallet,
    'SODAX Dev Wallet is not in the wallet modal: is the demo on :3000 a reused server started without VITE_SODAX_DEV_WALLET=1, or is the signer down?',
  ).toBeVisible({ timeout: 15_000 });
  await devWallet.click();
  const source = page.getByRole('textbox', { name: 'Source address' });
  await expect(source).toHaveValue(/^0x[0-9a-fA-F]{40}$/);
  await page.keyboard.press('Escape');
  return source.inputValue();
}
