// The chain a `sodax.dex.assetService` call acts on, as the compiler sees it. `pnpm checkTs` is the check: nothing here is called.
import { ChainKeys, type SpokeChainKey } from '@sodax/types';
import { expect, it } from 'vitest';
import { Sodax } from '../../Sodax.js';
import { chains, features } from '../../all.js';
import type { ActingChain, Same } from '../../test-utils/typeTests.js';

const service = new Sodax({ chains: { evm: chains.evm }, features: { dex: features.dex } }).dex.assetService;
const everything = new Sodax({ chains, features }).dex.assetService;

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
    [
      service.executeDeposit<Listed, false>,
      service.executeDeposit<Hub, false>,
      everything.executeDeposit<SpokeChainKey, false>,
    ],
    [
      service.executeWithdraw<Listed, false>,
      service.executeWithdraw<Hub, false>,
      everything.executeWithdraw<SpokeChainKey, false>,
    ],
    [service.deposit<Listed>, service.deposit<Hub>, everything.deposit<SpokeChainKey>],
    [service.withdraw<Listed>, service.withdraw<Hub>, everything.withdraw<SpokeChainKey>],
  ];
  expect(accepted).toHaveLength(6);
});

it('refuses a chain whose chain type is not listed', () => {
  const refused = [
    // @ts-expect-error solana is not listed
    service.isAllowanceValid<Unlisted, false>,
    // @ts-expect-error solana is not listed
    service.approve<Unlisted, false>,
    // @ts-expect-error solana is not listed
    service.executeDeposit<Unlisted, false>,
    // @ts-expect-error solana is not listed
    service.executeWithdraw<Unlisted, false>,
    // @ts-expect-error solana is not listed
    service.deposit<Unlisted>,
    // @ts-expect-error solana is not listed
    service.withdraw<Unlisted>,
  ];
  expect(refused).toHaveLength(6);
});

it('types the chain field of the parameter by that chain, so a call with an unlisted chain does not compile', () => {
  const chainOfTheCall: true[] = [
    true satisfies Same<ActingChain<Parameters<typeof service.isAllowanceValid<Listed, false>>[0]>, Listed>,
    true satisfies Same<ActingChain<Parameters<typeof service.approve<Listed, false>>[0]>, Listed>,
    true satisfies Same<ActingChain<Parameters<typeof service.executeDeposit<Listed, false>>[0]>, Listed>,
    true satisfies Same<ActingChain<Parameters<typeof service.executeWithdraw<Listed, false>>[0]>, Listed>,
    true satisfies Same<ActingChain<Parameters<typeof service.deposit<Listed>>[0]>, Listed>,
    true satisfies Same<ActingChain<Parameters<typeof service.withdraw<Listed>>[0]>, Listed>,
  ];
  expect(chainOfTheCall).toHaveLength(6);
});

it('delivers to a chain whose chain type is not listed', () => {
  const destination: NonNullable<Parameters<typeof service.withdraw<Listed>>[0]['params']['dst']>['dstChainKey'] =
    ChainKeys.SOLANA_MAINNET;
  expect(destination).toBe(ChainKeys.SOLANA_MAINNET);
});
