import { describe, expect, it } from 'vitest';
import { CHAIN_KEYS, HUB_CHAIN_KEY, isMpcRelayChainKey, type HubChainKey, type SpokeChainKey } from '@sodax/types';
import { Sodax } from '../shared/entities/Sodax.js';
import { connectChains } from './chain-contracts.js';

const { services, contracts } = connectChains(new Sodax().config);
const spokeKeys = CHAIN_KEYS.filter((key): key is Exclude<SpokeChainKey, HubChainKey> => key !== HUB_CHAIN_KEY);

describe('connectChains', () => {
  it("has a contract for every chain key but the hub's", () => {
    expect(Object.keys(contracts).sort()).toEqual([...spokeKeys].sort());
  });

  it.each(spokeKeys)('%s settles through the MPC relay exactly when the chain list says so', key => {
    const { service, settlement } = contracts[key];
    expect(settlement.via).toBe(isMpcRelayChainKey(key) ? 'mpcRelay' : 'intentRelay');
    if (settlement.via === 'mpcRelay') expect(settlement.relay).toBe(service);
  });

  it('serves every chain of a family with the one service of that family', () => {
    expect(contracts.hedera.service).toBe(services.evm);
    expect(contracts.monad.service).toBe(services.monad);
    expect(contracts.stellar.service).toBe(services.stellar);
    expect(contracts.stellar.operations).toBe(services.stellar);
  });
});
