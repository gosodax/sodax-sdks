import { describe, expect, it } from 'vitest';
import {
  CHAIN_KEYS,
  HUB_CHAIN_KEY,
  getChainType,
  isMpcRelayChainKey,
  type HubChainKey,
  type SpokeChainKey,
} from '@sodax/types';
import { chains, features } from './all.js';
import { delivery } from './delivery/index.js';
import type { ChainContracts } from './shared/chain/ChainContract.js';
import type { ChainServices } from './shared/chain/ChainEntry.js';
import { Sodax } from './Sodax.js';

type SpokeOnlyChainKey = Exclude<SpokeChainKey, HubChainKey>;

const config = new Sodax({ chains, features }).config;
const connected = Object.values(chains).map(entry => entry.connect(config));
const services = connected.reduce<Partial<ChainServices>>((all, { services }) => ({ ...all, ...services }), {});
const contracts = connected.reduce<Partial<ChainContracts<SpokeOnlyChainKey>>>(
  (all, { contracts }) => ({ ...all, ...contracts }),
  {},
);
const spokeKeys = CHAIN_KEYS.filter((key): key is SpokeOnlyChainKey => key !== HUB_CHAIN_KEY);

describe('the entries of every chain type', () => {
  it("have a contract for every chain key but the hub's", () => {
    expect(Object.keys(contracts).sort()).toEqual([...spokeKeys].sort());
  });

  it.each(spokeKeys)('%s settles through the MPC relay exactly when the chain list says so', key => {
    const contract = contracts[key];
    expect(contract?.settlement.via).toBe(isMpcRelayChainKey(key) ? 'mpcRelay' : 'intentRelay');
    if (contract?.settlement.via === 'mpcRelay') expect(contract.settlement.relay).toBe(contract.service);
  });

  it.each(spokeKeys)('%s has core read the grant of a recipient exactly when its approval gates receipt', key => {
    expect(delivery[getChainType(key)].receiptGrant !== null).toBe(contracts[key]?.approval?.gates === 'receipt');
  });

  it('serve every chain of a family with the one service of that family', () => {
    expect(contracts.hedera?.service).toBe(services.evm);
    expect(contracts.monad?.service).toBe(services.monad);
    expect(contracts.stellar?.service).toBe(services.stellar);
    expect(contracts.stellar?.operations).toBe(services.stellar);
    expect(services.stellar).toBeDefined();
  });
});

describe('the folder of every chain type and feature', () => {
  it.each(Object.entries(chains))('chains/%s exports its entry under its own name', async (name, entry) => {
    const index: Record<string, unknown> = await import(`./chains/${name}/index.ts`);
    expect(index[name]).toBe(entry);
  });

  it.each(Object.entries(features))('features/%s exports its entry under its own name', async (name, entry) => {
    const index: Record<string, unknown> = await import(`./features/${name}/index.ts`);
    expect(index[name]).toBe(entry);
  });
});
