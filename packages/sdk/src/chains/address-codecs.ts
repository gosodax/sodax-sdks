import type { ChainType } from '@sodax/types';
import type { AddressCodec } from '../shared/chain/AddressCodec.js';
import { bitcoinAddressCodec } from './bitcoin/address.js';
import { cardanoAddressCodec } from './cardano/address.js';
import { evmAddressCodec } from './evm/address.js';
import { injectiveAddressCodec } from './injective/address.js';
import { nearAddressCodec } from './near/address.js';
import { solanaAddressCodec } from './solana/address.js';
import { stacksAddressCodec } from './stacks/address.js';
import { stellarAddressCodec } from './stellar/address.js';
import { suiAddressCodec } from './sui/address.js';
import { tonAddressCodec } from './ton/address.js';
import { tronAddressCodec } from './tron/address.js';
import { xrpAddressCodec } from './xrp/address.js';
import { zcashAddressCodec } from './zcash/address.js';

/** Every chain type's address codec. A chain type without one does not compile. */
export const addressCodecs: Readonly<Record<ChainType, AddressCodec>> = {
  EVM: evmAddressCodec,
  INJECTIVE: injectiveAddressCodec,
  SUI: suiAddressCodec,
  STELLAR: stellarAddressCodec,
  SOLANA: solanaAddressCodec,
  STACKS: stacksAddressCodec,
  NEAR: nearAddressCodec,
  BITCOIN: bitcoinAddressCodec,
  TRON: tronAddressCodec,
  XRP: xrpAddressCodec,
  TON: tonAddressCodec,
  ZCASH: zcashAddressCodec,
  CARDANO: cardanoAddressCodec,
};
