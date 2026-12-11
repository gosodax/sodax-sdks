/**
 * Fails when the dev wallet leaked: its page-side code in a production build (`--no-wallet-code <dir>`)
 * or the private key in SODAX_DEV_WALLET_PRIVATE_KEY anywhere under the given paths.
 *
 *   node scripts/dev-wallet/check-leaks.mjs --no-wallet-code dist
 *   node scripts/dev-wallet/check-leaks.mjs dist test-results ~/.config/sodax/dev-wallet-audit.jsonl
 */
import { findFilesContaining, KEY_ENV, keyNeedle } from './scan.mjs';

// The rdns the page-side wallet announces (src/lib/dev-wallet/index.ts); keep the two in step.
const WALLET_CODE_MARKER = 'com.sodax.devwallet';

const args = process.argv.slice(2);
const codeDirs = [];
const keyPaths = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--no-wallet-code') codeDirs.push(args[++i]);
  else keyPaths.push(args[i]);
}

let failed = false;
const report = (hits, what) => {
  if (!hits.length) return;
  failed = true;
  console.error(`${what}:\n  ${hits.join('\n  ')}`);
};

report(findFilesContaining(codeDirs, [WALLET_CODE_MARKER]), 'Dev wallet code found in a production build');
const key = process.env[KEY_ENV];
if (key) report(findFilesContaining([...codeDirs, ...keyPaths], [keyNeedle(key)]), 'Dev wallet private key found in');
else console.log(`${KEY_ENV} is not set; skipped the key scan.`);
if (failed) process.exit(1);
console.log('No dev wallet leak found.');
