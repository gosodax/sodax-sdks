import { getChainType, type ChainType, type MpcRelayChainKey } from '@sodax/types';
import { bitcoinDelivery } from './bitcoin.js';
import { cardanoDelivery } from './cardano.js';
import type { Delivery, HubReleaseTiming } from './Delivery.js';
import { evmDelivery } from './evm.js';
import { injectiveDelivery } from './injective.js';
import { nearDelivery } from './near.js';
import { solanaDelivery } from './solana.js';
import { stacksDelivery } from './stacks.js';
import { stellarDelivery } from './stellar.js';
import { suiDelivery } from './sui.js';
import { tonDelivery } from './ton.js';
import { tronDelivery } from './tron.js';
import { xrpDelivery } from './xrp.js';
import { zcashDelivery } from './zcash.js';

/** How SODAX delivers to each chain type. A chain type that leaves one of the three statements out does not compile. */
export const delivery: { readonly [T in ChainType]: Delivery<T> } = {
  EVM: evmDelivery,
  INJECTIVE: injectiveDelivery,
  SUI: suiDelivery,
  STELLAR: stellarDelivery,
  SOLANA: solanaDelivery,
  STACKS: stacksDelivery,
  NEAR: nearDelivery,
  BITCOIN: bitcoinDelivery,
  TRON: tronDelivery,
  XRP: xrpDelivery,
  TON: tonDelivery,
  ZCASH: zcashDelivery,
  CARDANO: cardanoDelivery,
};

export function hubReleaseTiming(chainKey: MpcRelayChainKey): HubReleaseTiming {
  const stated: Partial<Record<MpcRelayChainKey, HubReleaseTiming>> = delivery[getChainType(chainKey)].hubRelease;
  const timing = stated[chainKey];
  if (!timing) throw new Error(`No hub release timing is stated for ${chainKey}`);
  return timing;
}
