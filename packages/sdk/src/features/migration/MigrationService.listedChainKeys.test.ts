// The chain a `sodax.migration` call acts on, as the compiler sees it. `pnpm checkTs` is the check: nothing here is called.
import { ChainKeys, type SpokeChainKey } from '@sodax/types';
import { expect, it } from 'vitest';
import { Sodax } from '../../Sodax.js';
import { chains, features } from '../../all.js';
import type { ActingChain, Same } from '../../test-utils/typeTests.js';

const service = new Sodax({ chains: { evm: chains.evm }, features: { migration: features.migration } }).migration;
const everything = new Sodax({ chains, features }).migration;

type Listed = typeof ChainKeys.BASE_MAINNET;
type Hub = typeof ChainKeys.SONIC_MAINNET;
type Unlisted = typeof ChainKeys.SOLANA_MAINNET;

it('takes a listed chain, the hub, and any chain where everything is listed', () => {
  const accepted = [
    [service.isAllowanceValid<Listed>, service.isAllowanceValid<Hub>, everything.isAllowanceValid<SpokeChainKey>],
    [service.approve<Listed, false>, service.approve<Hub, false>, everything.approve<SpokeChainKey, false>],
    [service.migratebnUSD<Listed>, service.migratebnUSD<Hub>, everything.migratebnUSD<SpokeChainKey>],
    [
      service.createMigratebnUSDIntent<Listed, false>,
      service.createMigratebnUSDIntent<Hub, false>,
      everything.createMigratebnUSDIntent<SpokeChainKey, false>,
    ],
  ];
  expect(accepted).toHaveLength(4);
});

it('refuses a chain whose chain type is not listed', () => {
  const refused = [
    // @ts-expect-error solana is not listed
    service.isAllowanceValid<Unlisted>,
    // @ts-expect-error solana is not listed
    service.approve<Unlisted, false>,
    // @ts-expect-error solana is not listed
    service.migratebnUSD<Unlisted>,
    // @ts-expect-error solana is not listed
    service.createMigratebnUSDIntent<Unlisted, false>,
  ];
  expect(refused).toHaveLength(4);
});

it('types the chain field of the parameter by that chain, so a call with an unlisted chain does not compile', () => {
  const chainOfTheCall: true[] = [
    true satisfies Same<ActingChain<Parameters<typeof service.isAllowanceValid<Listed>>[0]>, Listed>,
    true satisfies Same<ActingChain<Parameters<typeof service.approve<Listed, false>>[0]>, Listed>,
    true satisfies Same<ActingChain<Parameters<typeof service.migratebnUSD<Listed>>[0]>, Listed>,
    true satisfies Same<ActingChain<Parameters<typeof service.createMigratebnUSDIntent<Listed, false>>[0]>, Listed>,
  ];
  expect(chainOfTheCall).toHaveLength(4);
});

it('delivers to a chain whose chain type is not listed', () => {
  const destination: Parameters<typeof service.migratebnUSD<Listed>>[0]['params']['dstChainKey'] =
    ChainKeys.SOLANA_MAINNET;
  expect(destination).toBe(ChainKeys.SOLANA_MAINNET);
});
