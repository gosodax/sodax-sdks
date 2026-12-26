// The chain a `sodax.moneyMarket` call acts on, as the compiler sees it. `pnpm checkTs` is the check: nothing here is called.
import { ChainKeys, type SpokeChainKey } from '@sodax/types';
import { expect, it } from 'vitest';
import { Sodax } from '../../Sodax.js';
import { chains, features } from '../../all.js';
import type { ActingChain, Same } from '../../test-utils/typeTests.js';

const service = new Sodax({ chains: { evm: chains.evm }, features: { moneyMarket: features.moneyMarket } }).moneyMarket;
const everything = new Sodax({ chains, features }).moneyMarket;

type Listed = typeof ChainKeys.BASE_MAINNET;
type Hub = typeof ChainKeys.SONIC_MAINNET;
type Unlisted = typeof ChainKeys.SOLANA_MAINNET;

it('takes a listed chain, the hub, and any chain where everything is listed', () => {
  const accepted = [
    [service.estimateGas<Listed>, service.estimateGas<Hub>, everything.estimateGas<SpokeChainKey>],
    [service.isAllowanceValid<Listed>, service.isAllowanceValid<Hub>, everything.isAllowanceValid<SpokeChainKey>],
    [service.approve<Listed, false>, service.approve<Hub, false>, everything.approve<SpokeChainKey, false>],
    [service.supply<Listed>, service.supply<Hub>, everything.supply<SpokeChainKey>],
    [
      service.createSupplyIntent<Listed, false>,
      service.createSupplyIntent<Hub, false>,
      everything.createSupplyIntent<SpokeChainKey, false>,
    ],
    [service.borrow<Listed>, service.borrow<Hub>, everything.borrow<SpokeChainKey>],
    [
      service.createBorrowIntent<Listed, false>,
      service.createBorrowIntent<Hub, false>,
      everything.createBorrowIntent<SpokeChainKey, false>,
    ],
    [service.withdraw<Listed>, service.withdraw<Hub>, everything.withdraw<SpokeChainKey>],
    [
      service.createWithdrawIntent<Listed, false>,
      service.createWithdrawIntent<Hub, false>,
      everything.createWithdrawIntent<SpokeChainKey, false>,
    ],
    [service.repay<Listed>, service.repay<Hub>, everything.repay<SpokeChainKey>],
    [
      service.createRepayIntent<Listed, false>,
      service.createRepayIntent<Hub, false>,
      everything.createRepayIntent<SpokeChainKey, false>,
    ],
  ];
  expect(accepted).toHaveLength(11);
});

it('refuses a chain whose chain type is not listed', () => {
  const refused = [
    // @ts-expect-error solana is not listed
    service.estimateGas<Unlisted>,
    // @ts-expect-error solana is not listed
    service.isAllowanceValid<Unlisted>,
    // @ts-expect-error solana is not listed
    service.approve<Unlisted, false>,
    // @ts-expect-error solana is not listed
    service.supply<Unlisted>,
    // @ts-expect-error solana is not listed
    service.createSupplyIntent<Unlisted, false>,
    // @ts-expect-error solana is not listed
    service.borrow<Unlisted>,
    // @ts-expect-error solana is not listed
    service.createBorrowIntent<Unlisted, false>,
    // @ts-expect-error solana is not listed
    service.withdraw<Unlisted>,
    // @ts-expect-error solana is not listed
    service.createWithdrawIntent<Unlisted, false>,
    // @ts-expect-error solana is not listed
    service.repay<Unlisted>,
    // @ts-expect-error solana is not listed
    service.createRepayIntent<Unlisted, false>,
  ];
  expect(refused).toHaveLength(11);
});

it('types the chain field of the parameter by that chain, so a call with an unlisted chain does not compile', () => {
  const chainOfTheCall: true[] = [
    true satisfies Same<ActingChain<Parameters<typeof service.estimateGas<Listed>>[0]>, Listed>,
    true satisfies Same<ActingChain<Parameters<typeof service.isAllowanceValid<Listed>>[0]>, Listed>,
    true satisfies Same<ActingChain<Parameters<typeof service.approve<Listed, false>>[0]>, Listed>,
    true satisfies Same<ActingChain<Parameters<typeof service.supply<Listed>>[0]>, Listed>,
    true satisfies Same<ActingChain<Parameters<typeof service.createSupplyIntent<Listed, false>>[0]>, Listed>,
    true satisfies Same<ActingChain<Parameters<typeof service.borrow<Listed>>[0]>, Listed>,
    true satisfies Same<ActingChain<Parameters<typeof service.createBorrowIntent<Listed, false>>[0]>, Listed>,
    true satisfies Same<ActingChain<Parameters<typeof service.withdraw<Listed>>[0]>, Listed>,
    true satisfies Same<ActingChain<Parameters<typeof service.createWithdrawIntent<Listed, false>>[0]>, Listed>,
    true satisfies Same<ActingChain<Parameters<typeof service.repay<Listed>>[0]>, Listed>,
    true satisfies Same<ActingChain<Parameters<typeof service.createRepayIntent<Listed, false>>[0]>, Listed>,
  ];
  expect(chainOfTheCall).toHaveLength(11);
});

it('delivers to a chain whose chain type is not listed', () => {
  const destination: Parameters<typeof service.borrow<Listed>>[0]['params']['dstChainKey'] = ChainKeys.SOLANA_MAINNET;
  expect(destination).toBe(ChainKeys.SOLANA_MAINNET);
});
