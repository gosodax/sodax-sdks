// The chain a `sodax.bridge` call acts on, as the compiler sees it. `pnpm checkTs` is the check: nothing here is called.
import { ChainKeys, type SpokeChainKey } from '@sodax/types';
import { expect, it } from 'vitest';
import { Sodax } from '../../Sodax.js';
import { chains, features } from '../../all.js';
import type { ActingChain, Same } from '../../test-utils/typeTests.js';

const service = new Sodax({ chains: { evm: chains.evm }, features: { bridge: features.bridge } }).bridge;
const everything = new Sodax({ chains, features }).bridge;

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
    [service.buildApproveTxs<Listed>, service.buildApproveTxs<Hub>, everything.buildApproveTxs<SpokeChainKey>],
    [service.bridge<Listed>, service.bridge<Hub>, everything.bridge<SpokeChainKey>],
    [
      service.getApprovalStrategy<Listed>,
      service.getApprovalStrategy<Hub>,
      everything.getApprovalStrategy<SpokeChainKey>,
    ],
    [service.bridgeWithApproval<Listed>, service.bridgeWithApproval<Hub>, everything.bridgeWithApproval<SpokeChainKey>],
    [
      service.createBridgeIntent<Listed, false>,
      service.createBridgeIntent<Hub, false>,
      everything.createBridgeIntent<SpokeChainKey, false>,
    ],
  ];
  expect(accepted).toHaveLength(7);
});

it('refuses a chain whose chain type is not listed', () => {
  const refused = [
    // @ts-expect-error solana is not listed
    service.isAllowanceValid<Unlisted, false>,
    // @ts-expect-error solana is not listed
    service.approve<Unlisted, false>,
    // @ts-expect-error solana is not listed
    service.buildApproveTxs<Unlisted>,
    // @ts-expect-error solana is not listed
    service.bridge<Unlisted>,
    // @ts-expect-error solana is not listed
    service.getApprovalStrategy<Unlisted>,
    // @ts-expect-error solana is not listed
    service.bridgeWithApproval<Unlisted>,
    // @ts-expect-error solana is not listed
    service.createBridgeIntent<Unlisted, false>,
  ];
  expect(refused).toHaveLength(7);
});

it('types the chain field of the parameter by that chain, so a call with an unlisted chain does not compile', () => {
  const chainOfTheCall: true[] = [
    true satisfies Same<ActingChain<Parameters<typeof service.isAllowanceValid<Listed, false>>[0]>, Listed>,
    true satisfies Same<ActingChain<Parameters<typeof service.approve<Listed, false>>[0]>, Listed>,
    true satisfies Same<ActingChain<Parameters<typeof service.buildApproveTxs<Listed>>[0]>, Listed>,
    true satisfies Same<ActingChain<Parameters<typeof service.bridge<Listed>>[0]>, Listed>,
    true satisfies Same<ActingChain<Parameters<typeof service.getApprovalStrategy<Listed>>[0]>, Listed>,
    true satisfies Same<ActingChain<Parameters<typeof service.bridgeWithApproval<Listed>>[0]>, Listed>,
    true satisfies Same<ActingChain<Parameters<typeof service.createBridgeIntent<Listed, false>>[0]>, Listed>,
  ];
  expect(chainOfTheCall).toHaveLength(7);
});

it('delivers to a chain whose chain type is not listed', () => {
  const destination: Parameters<typeof service.bridge<Listed>>[0]['params']['dstChainKey'] = ChainKeys.SOLANA_MAINNET;
  expect(destination).toBe(ChainKeys.SOLANA_MAINNET);
});
