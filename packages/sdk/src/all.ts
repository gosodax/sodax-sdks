import { bitcoin } from './chains/bitcoin/entry.js';
import { cardano } from './chains/cardano/entry.js';
import { evm } from './chains/evm/entry.js';
import { injective } from './chains/injective/entry.js';
import { near } from './chains/near/entry.js';
import { solana } from './chains/solana/entry.js';
import { stacks } from './chains/stacks/entry.js';
import { stellar } from './chains/stellar/entry.js';
import { sui } from './chains/sui/entry.js';
import { ton } from './chains/ton/entry.js';
import { tron } from './chains/tron/entry.js';
import { xrp } from './chains/xrp/entry.js';
import { zcash } from './chains/zcash/entry.js';
import { bridge } from './features/bridge/entry.js';
import { dex } from './features/dex/entry.js';
import { leverageYield } from './features/leverageYield/entry.js';
import { migration } from './features/migration/entry.js';
import { moneyMarket } from './features/moneyMarket/entry.js';
import { partners } from './features/partners/entry.js';
import { recovery } from './features/recovery/entry.js';
import { sponsoring } from './features/sponsoring/entry.js';
import { staking } from './features/staking/entry.js';
import { swaps } from './features/swaps/entry.js';
import type { ChainEntries } from './shared/chain/ChainEntry.js';
import type { FeatureEntries } from './shared/entities/FeatureEntry.js';

/** Every chain type's entry. */
export const chains: ChainEntries = {
  evm,
  injective,
  sui,
  solana,
  stellar,
  bitcoin,
  near,
  stacks,
  tron,
  xrp,
  ton,
  zcash,
  cardano,
};

/** Every feature's entry. */
export const features: FeatureEntries = {
  swaps,
  moneyMarket,
  dex,
  migration,
  bridge,
  staking,
  partners,
  recovery,
  leverageYield,
  sponsoring,
};
