import { describe, expect, it, vi } from 'vitest';
import { ChainKeys, type EvmChainKey, getEvmChainKeyByChainId, isMpcRelayChainKey } from '@sodax/types';
import { SODAX_EVM_CHAINS } from '@/xchains/evm/EvmXService.js';
import { PRIVY_SPONSORABLE_CHAIN_KEYS } from '@/privy/constants.js';
import { resolveSponsoredChainIds, type SponsorGas } from './sponsorGas.js';

const notSponsorable = (key: string) => `privy(): sponsorGas '${key}' is not a sponsorable chain and is ignored.`;

const sponsorableIds = PRIVY_SPONSORABLE_CHAIN_KEYS.map(
  key => SODAX_EVM_CHAINS.find(chain => getEvmChainKeyByChainId(chain.id) === key)?.id,
);

describe('resolveSponsoredChainIds', () => {
  it.each<{ name: string; input: SponsorGas | undefined; expected: number[]; warnings: string[] }>([
    { name: 'undefined', input: undefined, expected: [], warnings: [] },
    { name: 'an empty array', input: [], expected: [], warnings: [] },
    { name: 'a single sponsorable key', input: [ChainKeys.BASE_MAINNET], expected: [8453], warnings: [] },
    {
      name: 'a chain outside the list',
      input: [ChainKeys.SONIC_MAINNET],
      expected: [],
      warnings: [notSponsorable(String(ChainKeys.SONIC_MAINNET))],
    },
    { name: 'an unknown key', input: ['nope' as EvmChainKey], expected: [], warnings: [notSponsorable('nope')] },
    {
      name: 'duplicates mixed with a dropped key',
      input: [ChainKeys.BASE_MAINNET, ChainKeys.SONIC_MAINNET, ChainKeys.BASE_MAINNET],
      expected: [8453],
      warnings: [notSponsorable(String(ChainKeys.SONIC_MAINNET))],
    },
    // A plain-JS caller can pass `false`, which the type does not allow.
    { name: 'false', input: false as unknown as SponsorGas, expected: [], warnings: [] },
    {
      name: 'Monad, an MPC-relay chain',
      input: [ChainKeys.MONAD_MAINNET],
      expected: [],
      warnings: [notSponsorable(String(ChainKeys.MONAD_MAINNET))],
    },
  ])('resolves $name', ({ input, expected, warnings }) => {
    const warn = vi.fn();

    const ids = resolveSponsoredChainIds(input, warn);

    expect([...ids].sort()).toEqual([...expected].sort());
    expect(warn.mock.calls).toEqual(warnings.map(message => [message]));
  });

  it('resolves true to the chain id of every sponsorable key', () => {
    const warn = vi.fn();

    const ids = resolveSponsoredChainIds(true, warn);

    expect(sponsorableIds.every(id => id !== undefined)).toBe(true);
    expect([...ids].sort()).toEqual([...new Set(sponsorableIds)].sort());
    expect(warn).not.toHaveBeenCalled();
  });

  it('lists no MPC-relay chain as sponsorable', () => {
    expect(PRIVY_SPONSORABLE_CHAIN_KEYS.every(key => !isMpcRelayChainKey(key))).toBe(true);
  });
});
