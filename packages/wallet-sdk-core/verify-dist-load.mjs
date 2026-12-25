import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

// A named ESM import that only a CommonJS dependency provides passes tsc and the bundler but throws at load.
const imported = await import('@sodax/wallet-sdk-core');
const required = createRequire(import.meta.url)('@sodax/wallet-sdk-core');

for (const build of [imported, required]) assert.equal(typeof build.XrpWalletProvider, 'function');
console.log('wallet-sdk-core loads with import and with require()');
