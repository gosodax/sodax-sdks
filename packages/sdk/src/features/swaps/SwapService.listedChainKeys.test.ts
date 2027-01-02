// The chain a `sodax.swaps` call acts on, as the compiler sees it. `pnpm checkTs` is the check: nothing here is called.
import { ChainKeys, type SpokeChainKey } from '@sodax/types';
import { expect, it } from 'vitest';
import { Sodax } from '../../Sodax.js';
import { chains, features } from '../../all.js';
import type { ActingChain, Same } from '../../test-utils/typeTests.js';

const service = new Sodax({ chains: { evm: chains.evm }, features: { swaps: features.swaps } }).swaps;
const everything = new Sodax({ chains, features }).swaps;

type Listed = typeof ChainKeys.BASE_MAINNET;
type Hub = typeof ChainKeys.SONIC_MAINNET;
type Unlisted = typeof ChainKeys.SOLANA_MAINNET;

it('takes a listed chain, the hub, and any chain where everything is listed', () => {
  const accepted = [
    [service.estimateGas<Listed>, service.estimateGas<Hub>, everything.estimateGas<SpokeChainKey>],
    [service.swap<Listed>, service.swap<Hub>, everything.swap<SpokeChainKey>],
    [
      service.getApprovalStrategy<Listed>,
      service.getApprovalStrategy<Hub>,
      everything.getApprovalStrategy<SpokeChainKey>,
    ],
    [service.swapWithApproval<Listed>, service.swapWithApproval<Hub>, everything.swapWithApproval<SpokeChainKey>],
    [service.isAllowanceValid<Listed>, service.isAllowanceValid<Hub>, everything.isAllowanceValid<SpokeChainKey>],
    [service.approve<Listed, false>, service.approve<Hub, false>, everything.approve<SpokeChainKey, false>],
    [service.buildApproveTxs<Listed>, service.buildApproveTxs<Hub>, everything.buildApproveTxs<SpokeChainKey>],
    [
      service.createIntent<Listed, false>,
      service.createIntent<Hub, false>,
      everything.createIntent<SpokeChainKey, false>,
    ],
    [service.createLimitOrder<Listed>, service.createLimitOrder<Hub>, everything.createLimitOrder<SpokeChainKey>],
    [
      service.createLimitOrderIntent<Listed, false>,
      service.createLimitOrderIntent<Hub, false>,
      everything.createLimitOrderIntent<SpokeChainKey, false>,
    ],
    [service.cancelLimitOrder<Listed>, service.cancelLimitOrder<Hub>, everything.cancelLimitOrder<SpokeChainKey>],
    [
      service.createCancelIntent<Listed, false>,
      service.createCancelIntent<Hub, false>,
      everything.createCancelIntent<SpokeChainKey, false>,
    ],
    [service.cancelIntent<Listed>, service.cancelIntent<Hub>, everything.cancelIntent<SpokeChainKey>],
  ];
  expect(accepted).toHaveLength(13);
});

it('refuses a chain whose chain type is not listed', () => {
  const refused = [
    // @ts-expect-error solana is not listed
    service.estimateGas<Unlisted>,
    // @ts-expect-error solana is not listed
    service.swap<Unlisted>,
    // @ts-expect-error solana is not listed
    service.getApprovalStrategy<Unlisted>,
    // @ts-expect-error solana is not listed
    service.swapWithApproval<Unlisted>,
    // @ts-expect-error solana is not listed
    service.isAllowanceValid<Unlisted>,
    // @ts-expect-error solana is not listed
    service.approve<Unlisted, false>,
    // @ts-expect-error solana is not listed
    service.buildApproveTxs<Unlisted>,
    // @ts-expect-error solana is not listed
    service.createIntent<Unlisted, false>,
    // @ts-expect-error solana is not listed
    service.createLimitOrder<Unlisted>,
    // @ts-expect-error solana is not listed
    service.createLimitOrderIntent<Unlisted, false>,
    // @ts-expect-error solana is not listed
    service.cancelLimitOrder<Unlisted>,
    // @ts-expect-error solana is not listed
    service.createCancelIntent<Unlisted, false>,
    // @ts-expect-error solana is not listed
    service.cancelIntent<Unlisted>,
  ];
  expect(refused).toHaveLength(13);
});

it('types the chain field of the parameter by that chain, so a call with an unlisted chain does not compile', () => {
  const chainOfTheCall: true[] = [
    true satisfies Same<ActingChain<Parameters<typeof service.estimateGas<Listed>>[0]>, Listed>,
    true satisfies Same<ActingChain<Parameters<typeof service.swap<Listed>>[0]>, Listed>,
    true satisfies Same<ActingChain<Parameters<typeof service.getApprovalStrategy<Listed>>[0]>, Listed>,
    true satisfies Same<ActingChain<Parameters<typeof service.swapWithApproval<Listed>>[0]>, Listed>,
    true satisfies Same<ActingChain<Parameters<typeof service.isAllowanceValid<Listed>>[0]>, Listed>,
    true satisfies Same<ActingChain<Parameters<typeof service.approve<Listed, false>>[0]>, Listed>,
    true satisfies Same<ActingChain<Parameters<typeof service.buildApproveTxs<Listed>>[0]>, Listed>,
    true satisfies Same<ActingChain<Parameters<typeof service.createIntent<Listed, false>>[0]>, Listed>,
    true satisfies Same<ActingChain<Parameters<typeof service.createLimitOrder<Listed>>[0]>, Listed>,
    true satisfies Same<ActingChain<Parameters<typeof service.createLimitOrderIntent<Listed, false>>[0]>, Listed>,
    true satisfies Same<ActingChain<Parameters<typeof service.cancelLimitOrder<Listed>>[0]>, Listed>,
    true satisfies Same<ActingChain<Parameters<typeof service.createCancelIntent<Listed, false>>[0]>, Listed>,
    true satisfies Same<ActingChain<Parameters<typeof service.cancelIntent<Listed>>[0]>, Listed>,
  ];
  expect(chainOfTheCall).toHaveLength(13);
});

it('delivers to a chain whose chain type is not listed', () => {
  const destination: Parameters<typeof service.swap<Listed>>[0]['params']['dstChainKey'] = ChainKeys.SOLANA_MAINNET;
  expect(destination).toBe(ChainKeys.SOLANA_MAINNET);
});
