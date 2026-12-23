import { expect, test } from '@playwright/test';
import { connectDevWallet } from './devWallet';
import { quote, selectChain } from './swapPage';

// Moves real funds from the dev wallet; playwright.config.ts includes it only under `pnpm e2e:spend`.
const route = {
  from: process.env.SODAX_DEV_WALLET_SPEND_FROM ?? 'Base',
  to: process.env.SODAX_DEV_WALLET_SPEND_TO ?? 'Arbitrum',
  amount: process.env.SODAX_DEV_WALLET_SPEND_AMOUNT ?? '0.002',
};

test(`swaps ${route.amount} from ${route.from} to ${route.to} with the dev wallet`, async ({ page }) => {
  test.setTimeout(600_000);
  await connectDevWallet(page);
  await selectChain(page, 'From', route.from);
  await selectChain(page, 'To', route.to);
  await quote(page, route.amount);

  await page.getByRole('button', { name: 'Swap', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Intent Swap Order' });
  const actionable = dialog.getByRole('button', { name: /^(Switch Chain|Swap|Approve, then Swap)$/ });
  const swapStatus = page.getByRole('status').filter({ hasText: /Swap|error/i });
  // Switch Chain, then Swap: click whatever the lifecycle offers until the swap is under way.
  for (let step = 0; step < 4; step++) {
    await expect(actionable.or(swapStatus).first()).toBeVisible();
    if (await swapStatus.isVisible()) break;
    await expect(actionable).toBeEnabled();
    await actionable.click();
  }

  // Decide only on proof: a source tx hash, settlement, or a failure before anything was sent.
  const sent = swapStatus.filter({ hasText: /source tx 0x[0-9a-f]{64}|Swap settled\./ });
  const maybeSent = swapStatus.filter({ hasText: /may have been submitted|sent the swap/ });
  // A failed swap closes the dialog and leaves only its error in the card's status.
  const failedBeforeSend = swapStatus.filter({
    hasNotText: /Swap in progress|Swap settled|may have been submitted|sent the swap/,
  });
  await expect(sent.or(maybeSent).or(failedBeforeSend).first()).toBeVisible({ timeout: 180_000 });
  if (await maybeSent.isVisible()) {
    throw new Error('The swap may have been sent without a tx hash; check the audit log before running again.');
  }
  if (await failedBeforeSend.isVisible()) {
    throw new Error(`The swap failed before sending: ${await swapStatus.textContent()}`);
  }

  const txHash = (await sent.textContent())?.match(/0x[0-9a-f]{64}/)?.[0];
  if (txHash) console.log(`dev wallet source tx: ${txHash}`);
  await expect(
    swapStatus.filter({ hasText: 'Swap settled.' }),
    `source tx ${txHash ?? '(unknown)'} did not settle in time; check it before running again`,
  ).toBeVisible({ timeout: 420_000 });
});
