// The chain a `sodax.dex.clService` call acts on, as the compiler sees it. `pnpm checkTs` is the check: nothing here is called.
import type { ChainKeys, SpokeChainKey } from '@sodax/types';
import { expect, it } from 'vitest';
import { Sodax } from '../../Sodax.js';
import { chains, features } from '../../all.js';
import type { ActingChain, Same } from '../../test-utils/typeTests.js';

const service = new Sodax({ chains: { evm: chains.evm }, features: { dex: features.dex } }).dex.clService;
const everything = new Sodax({ chains, features }).dex.clService;

type Listed = typeof ChainKeys.BASE_MAINNET;
type Hub = typeof ChainKeys.SONIC_MAINNET;
type Unlisted = typeof ChainKeys.SOLANA_MAINNET;

it('takes a listed chain, the hub, and any chain where everything is listed', () => {
  const accepted = [
    [
      service.executeSupplyLiquidity<Listed, false>,
      service.executeSupplyLiquidity<Hub, false>,
      everything.executeSupplyLiquidity<SpokeChainKey, false>,
    ],
    [
      service.executeIncreaseLiquidity<Listed, false>,
      service.executeIncreaseLiquidity<Hub, false>,
      everything.executeIncreaseLiquidity<SpokeChainKey, false>,
    ],
    [
      service.executeDecreaseLiquidity<Listed, false>,
      service.executeDecreaseLiquidity<Hub, false>,
      everything.executeDecreaseLiquidity<SpokeChainKey, false>,
    ],
    [service.supplyLiquidity<Listed>, service.supplyLiquidity<Hub>, everything.supplyLiquidity<SpokeChainKey>],
    [service.increaseLiquidity<Listed>, service.increaseLiquidity<Hub>, everything.increaseLiquidity<SpokeChainKey>],
    [service.decreaseLiquidity<Listed>, service.decreaseLiquidity<Hub>, everything.decreaseLiquidity<SpokeChainKey>],
    [
      service.executeClaimRewards<Listed, false>,
      service.executeClaimRewards<Hub, false>,
      everything.executeClaimRewards<SpokeChainKey, false>,
    ],
    [service.claimRewards<Listed>, service.claimRewards<Hub>, everything.claimRewards<SpokeChainKey>],
  ];
  expect(accepted).toHaveLength(8);
});

it('refuses a chain whose chain type is not listed', () => {
  const refused = [
    // @ts-expect-error solana is not listed
    service.executeSupplyLiquidity<Unlisted, false>,
    // @ts-expect-error solana is not listed
    service.executeIncreaseLiquidity<Unlisted, false>,
    // @ts-expect-error solana is not listed
    service.executeDecreaseLiquidity<Unlisted, false>,
    // @ts-expect-error solana is not listed
    service.supplyLiquidity<Unlisted>,
    // @ts-expect-error solana is not listed
    service.increaseLiquidity<Unlisted>,
    // @ts-expect-error solana is not listed
    service.decreaseLiquidity<Unlisted>,
    // @ts-expect-error solana is not listed
    service.executeClaimRewards<Unlisted, false>,
    // @ts-expect-error solana is not listed
    service.claimRewards<Unlisted>,
  ];
  expect(refused).toHaveLength(8);
});

it('types the chain field of the parameter by that chain, so a call with an unlisted chain does not compile', () => {
  const chainOfTheCall: true[] = [
    true satisfies Same<ActingChain<Parameters<typeof service.executeSupplyLiquidity<Listed, false>>[0]>, Listed>,
    true satisfies Same<ActingChain<Parameters<typeof service.executeIncreaseLiquidity<Listed, false>>[0]>, Listed>,
    true satisfies Same<ActingChain<Parameters<typeof service.executeDecreaseLiquidity<Listed, false>>[0]>, Listed>,
    true satisfies Same<ActingChain<Parameters<typeof service.supplyLiquidity<Listed>>[0]>, Listed>,
    true satisfies Same<ActingChain<Parameters<typeof service.increaseLiquidity<Listed>>[0]>, Listed>,
    true satisfies Same<ActingChain<Parameters<typeof service.decreaseLiquidity<Listed>>[0]>, Listed>,
    true satisfies Same<ActingChain<Parameters<typeof service.executeClaimRewards<Listed, false>>[0]>, Listed>,
    true satisfies Same<ActingChain<Parameters<typeof service.claimRewards<Listed>>[0]>, Listed>,
  ];
  expect(chainOfTheCall).toHaveLength(8);
});
