import type { SodaxChainWallets } from './chainWallets.js';
import { bitcoinWallets } from './xchains/bitcoin/wallets.js';
import { cardanoWallets } from './xchains/cardano/wallets.js';
import { evmWallets } from './xchains/evm/wallets.js';
import { injectiveWallets } from './xchains/injective/wallets.js';
import { nearWallets } from './xchains/near/wallets.js';
import { solanaWallets } from './xchains/solana/wallets.js';
import { stacksWallets } from './xchains/stacks/wallets.js';
import { stellarWallets } from './xchains/stellar/wallets.js';
import { suiWallets } from './xchains/sui/wallets.js';
import { tonWallets } from './xchains/ton/wallets.js';
import { tronWallets } from './xchains/tron/wallets.js';
import { xrpWallets } from './xchains/xrp/wallets.js';
import { zcashWallets } from './xchains/zcash/wallets.js';

/** The entry of every chain type, for `SodaxWalletProvider`. */
export const chainRegistry: Required<SodaxChainWallets> = {
  EVM: evmWallets,
  SUI: suiWallets,
  SOLANA: solanaWallets,
  BITCOIN: bitcoinWallets,
  INJECTIVE: injectiveWallets,
  STELLAR: stellarWallets,
  NEAR: nearWallets,
  STACKS: stacksWallets,
  TRON: tronWallets,
  XRP: xrpWallets,
  TON: tonWallets,
  ZCASH: zcashWallets,
  CARDANO: cardanoWallets,
};
