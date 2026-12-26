// The chain a `sodax.staking` call acts on, as the compiler sees it. `pnpm checkTs` is the check: nothing here is called.
import type { ChainKeys, SpokeChainKey } from '@sodax/types';
import { expect, it } from 'vitest';
import { Sodax } from '../../Sodax.js';
import { chains, features } from '../../all.js';
import type { ActingChain, Same } from '../../test-utils/typeTests.js';

const service = new Sodax({ chains: { evm: chains.evm }, features: { staking: features.staking } }).staking;
const everything = new Sodax({ chains, features }).staking;

type Listed = typeof ChainKeys.BASE_MAINNET;
type Hub = typeof ChainKeys.SONIC_MAINNET;
type Unlisted = typeof ChainKeys.SOLANA_MAINNET;

it('takes a listed chain, the hub, and any chain where everything is listed', () => {
  const accepted = [
    [
      service.isAllowanceValid<Listed, false>,
      service.isAllowanceValid<Hub, false>,
      everything.isAllowanceValid<SpokeChainKey, false>,
    ],
    [service.approve<Listed, false>, service.approve<Hub, false>, everything.approve<SpokeChainKey, false>],
    [service.stake<Listed>, service.stake<Hub>, everything.stake<SpokeChainKey>],
    [
      service.createStakeIntent<Listed, false>,
      service.createStakeIntent<Hub, false>,
      everything.createStakeIntent<SpokeChainKey, false>,
    ],
    [service.unstake<Listed>, service.unstake<Hub>, everything.unstake<SpokeChainKey>],
    [
      service.createUnstakeIntent<Listed, false>,
      service.createUnstakeIntent<Hub, false>,
      everything.createUnstakeIntent<SpokeChainKey, false>,
    ],
    [service.instantUnstake<Listed>, service.instantUnstake<Hub>, everything.instantUnstake<SpokeChainKey>],
    [
      service.createInstantUnstakeIntent<Listed, false>,
      service.createInstantUnstakeIntent<Hub, false>,
      everything.createInstantUnstakeIntent<SpokeChainKey, false>,
    ],
    [service.claim<Listed>, service.claim<Hub>, everything.claim<SpokeChainKey>],
    [
      service.createClaimIntent<Listed, false>,
      service.createClaimIntent<Hub, false>,
      everything.createClaimIntent<SpokeChainKey, false>,
    ],
    [service.cancelUnstake<Listed>, service.cancelUnstake<Hub>, everything.cancelUnstake<SpokeChainKey>],
    [
      service.createCancelUnstakeIntent<Listed, false>,
      service.createCancelUnstakeIntent<Hub, false>,
      everything.createCancelUnstakeIntent<SpokeChainKey, false>,
    ],
  ];
  expect(accepted).toHaveLength(12);
});

it('refuses a chain whose chain type is not listed', () => {
  const refused = [
    // @ts-expect-error solana is not listed
    service.isAllowanceValid<Unlisted, false>,
    // @ts-expect-error solana is not listed
    service.approve<Unlisted, false>,
    // @ts-expect-error solana is not listed
    service.stake<Unlisted>,
    // @ts-expect-error solana is not listed
    service.createStakeIntent<Unlisted, false>,
    // @ts-expect-error solana is not listed
    service.unstake<Unlisted>,
    // @ts-expect-error solana is not listed
    service.createUnstakeIntent<Unlisted, false>,
    // @ts-expect-error solana is not listed
    service.instantUnstake<Unlisted>,
    // @ts-expect-error solana is not listed
    service.createInstantUnstakeIntent<Unlisted, false>,
    // @ts-expect-error solana is not listed
    service.claim<Unlisted>,
    // @ts-expect-error solana is not listed
    service.createClaimIntent<Unlisted, false>,
    // @ts-expect-error solana is not listed
    service.cancelUnstake<Unlisted>,
    // @ts-expect-error solana is not listed
    service.createCancelUnstakeIntent<Unlisted, false>,
  ];
  expect(refused).toHaveLength(12);
});

it('types the chain field of the parameter by that chain, so a call with an unlisted chain does not compile', () => {
  const chainOfTheCall: true[] = [
    true satisfies Same<ActingChain<Parameters<typeof service.isAllowanceValid<Listed, false>>[0]>, Listed>,
    true satisfies Same<ActingChain<Parameters<typeof service.approve<Listed, false>>[0]>, Listed>,
    true satisfies Same<ActingChain<Parameters<typeof service.stake<Listed>>[0]>, Listed>,
    true satisfies Same<ActingChain<Parameters<typeof service.createStakeIntent<Listed, false>>[0]>, Listed>,
    true satisfies Same<ActingChain<Parameters<typeof service.unstake<Listed>>[0]>, Listed>,
    true satisfies Same<ActingChain<Parameters<typeof service.createUnstakeIntent<Listed, false>>[0]>, Listed>,
    true satisfies Same<ActingChain<Parameters<typeof service.instantUnstake<Listed>>[0]>, Listed>,
    true satisfies Same<ActingChain<Parameters<typeof service.createInstantUnstakeIntent<Listed, false>>[0]>, Listed>,
    true satisfies Same<ActingChain<Parameters<typeof service.claim<Listed>>[0]>, Listed>,
    true satisfies Same<ActingChain<Parameters<typeof service.createClaimIntent<Listed, false>>[0]>, Listed>,
    true satisfies Same<ActingChain<Parameters<typeof service.cancelUnstake<Listed>>[0]>, Listed>,
    true satisfies Same<ActingChain<Parameters<typeof service.createCancelUnstakeIntent<Listed, false>>[0]>, Listed>,
  ];
  expect(chainOfTheCall).toHaveLength(12);
});
