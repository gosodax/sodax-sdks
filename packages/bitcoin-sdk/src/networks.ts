import { initEccLib } from 'bitcoinjs-lib/src/ecc_lib.js';
import { bitcoin, testnet } from 'bitcoinjs-lib/src/networks.js';
import { ecc } from './ecc.js';

function setUpNetworks() {
  // Apps that share this bitcoinjs-lib copy rely on it being set up. Its self-check needs a global Buffer.
  initEccLib(ecc, { DANGER_DO_NOT_VERIFY_ECCLIB: true });
  return { bitcoin, testnet };
}

/** The networks of `bitcoinjs-lib`. Code that uses them also sets up its curve library, as soon as it loads. */
export const networks = /* @__PURE__ */ setUpNetworks();
