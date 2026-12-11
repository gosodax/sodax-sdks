import fs from 'node:fs';
import { expect, test } from '@playwright/test';
import { connectDevWallet } from './devWallet';
import { E2E_AUDIT_LOG } from './paths';
import { quote } from './swapPage';

test('connects the dev wallet and gets a quote without sending a transaction', async ({ page }) => {
  expect(await connectDevWallet(page)).toMatch(/^0x/);
  await quote(page, '0.001');

  const audited = fs.existsSync(E2E_AUDIT_LOG) ? fs.readFileSync(E2E_AUDIT_LOG, 'utf8') : '';
  const sent = audited
    .split('\n')
    .filter(Boolean)
    .map(line => JSON.parse(line))
    .filter(entry => entry.method === 'eth_sendTransaction');
  expect(sent).toEqual([]);
});
