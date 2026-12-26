/**
 * A chain type states its address bytes, its recipient check, the grant a recipient needs and its hub release
 * timing, or it does not compile.
 */
import { ChainKeys, MpcRelayChainMap, type ChainType } from '@sodax/types';
import { describe, expect, it } from 'vitest';
import { isMpcRelayChainKeyType } from '../shared/guards.js';
import type { Delivery } from './Delivery.js';
import { delivery, hubReleaseTiming } from './index.js';
import { noRecipientCheck } from './recipient.js';

type Statements = {
  address: Delivery<'TRON'>['address'];
  timing: Delivery<'TRON'>['hubRelease']['tron'];
};

/** Compiled and never run: a line under `@ts-expect-error` that starts to compile fails `pnpm checkTs`. */
function incompleteStatements({ address, timing }: Statements): unknown[] {
  // @ts-expect-error a chain type that does not say how it writes addresses
  const noAddress: Delivery<'SOLANA'> = { checkRecipient: noRecipientCheck, receiptGrant: null, hubRelease: {} };
  // @ts-expect-error a chain type that does not say whether a recipient can receive
  const noRecipientCheckStated: Delivery<'SOLANA'> = { address, receiptGrant: null, hubRelease: {} };
  // @ts-expect-error a chain type that does not say which grant a recipient needs
  const noReceiptGrant: Delivery<'SOLANA'> = { address, checkRecipient: noRecipientCheck, hubRelease: {} };
  // @ts-expect-error a chain type that does not state its hub release
  const noHubRelease: Delivery<'SOLANA'> = { address, checkRecipient: noRecipientCheck, receiptGrant: null };
  const stated = { address, checkRecipient: noRecipientCheck, receiptGrant: null };
  // @ts-expect-error an MPC relay chain without its timing
  const noTiming: Delivery<'TRON'> = { ...stated, hubRelease: {} };
  const { TRON: _left, ...withoutTron } = delivery;
  // @ts-expect-error a table that leaves a chain type out
  const incomplete: { readonly [T in ChainType]: Delivery<T> } = withoutTron;

  const complete: Delivery<'TRON'> = { ...stated, hubRelease: { tron: timing } };
  return [noAddress, noRecipientCheckStated, noReceiptGrant, noHubRelease, noTiming, incomplete, complete];
}

describe('delivery', () => {
  it('does not compile for a chain type that leaves a statement out', () => {
    expect(incompleteStatements).toBeTypeOf('function');
  });

  it('states a hub release timing for every MPC relay chain', () => {
    const chainKeys = Object.values(ChainKeys).filter(isMpcRelayChainKeyType);
    expect(chainKeys).toHaveLength(Object.keys(MpcRelayChainMap).length);
    for (const chainKey of chainKeys) {
      const { settlementFloorMs, renotifyIntervalMs } = hubReleaseTiming(chainKey);
      expect(settlementFloorMs, chainKey).toBeGreaterThan(renotifyIntervalMs);
      expect(renotifyIntervalMs, chainKey).toBeGreaterThan(0);
    }
  });
});
