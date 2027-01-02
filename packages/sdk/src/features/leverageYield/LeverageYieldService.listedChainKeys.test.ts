// The chain a `sodax.leverageYield` call acts on, as the compiler sees it. `pnpm checkTs` is the check: nothing here is called.
import { ChainKeys, type SpokeChainKey } from '@sodax/types';
import { expect, it } from 'vitest';
import { Sodax } from '../../Sodax.js';
import { chains, features } from '../../all.js';
import type { ActingChain, Same } from '../../test-utils/typeTests.js';
import type { LeverageYieldSwapDepositParams, VaultSwapActionParams } from './LeverageYieldService.js';

const service = new Sodax({ chains: { evm: chains.evm }, features: { leverageYield: features.leverageYield } })
  .leverageYield;
const everything = new Sodax({ chains, features }).leverageYield;

type Listed = typeof ChainKeys.BASE_MAINNET;
type Hub = typeof ChainKeys.SONIC_MAINNET;
type Unlisted = typeof ChainKeys.SOLANA_MAINNET;

it('takes a listed chain, the hub, and any chain where everything is listed', () => {
  const accepted = [
    [
      service.createVaultIntent<Listed, false>,
      service.createVaultIntent<Hub, false>,
      everything.createVaultIntent<SpokeChainKey, false>,
    ],
    [service.vaultSwap<Listed>, service.vaultSwap<Hub>, everything.vaultSwap<SpokeChainKey>],
    [
      service.getApprovalStrategy<Listed>,
      service.getApprovalStrategy<Hub>,
      everything.getApprovalStrategy<SpokeChainKey>,
    ],
    [
      service.vaultSwapWithApproval<Listed>,
      service.vaultSwapWithApproval<Hub>,
      everything.vaultSwapWithApproval<SpokeChainKey>,
    ],
    [
      service.isPositionFundingAllowanceValid<Listed>,
      service.isPositionFundingAllowanceValid<Hub>,
      everything.isPositionFundingAllowanceValid<SpokeChainKey>,
    ],
    [
      service.approvePositionFunding<Listed>,
      service.approvePositionFunding<Hub>,
      everything.approvePositionFunding<SpokeChainKey>,
    ],
    [service.openPosition<Listed>, service.openPosition<Hub>, everything.openPosition<SpokeChainKey>],
    [
      service.openPositionFromDebtToken<Listed>,
      service.openPositionFromDebtToken<Hub>,
      everything.openPositionFromDebtToken<SpokeChainKey>,
    ],
    [
      service.openLeveragePosition<Listed>,
      service.openLeveragePosition<Hub>,
      everything.openLeveragePosition<SpokeChainKey>,
    ],
    [
      service.submitLeveragePositionIntent<Listed>,
      service.submitLeveragePositionIntent<Hub>,
      everything.submitLeveragePositionIntent<SpokeChainKey>,
    ],
    [
      service.runLeveragePositionOperation<Listed>,
      service.runLeveragePositionOperation<Hub>,
      everything.runLeveragePositionOperation<SpokeChainKey>,
    ],
    [service.operatePosition<Listed>, service.operatePosition<Hub>, everything.operatePosition<SpokeChainKey>],
  ];
  expect(accepted).toHaveLength(12);
});

it('refuses a chain whose chain type is not listed', () => {
  const refused = [
    // @ts-expect-error solana is not listed
    service.createVaultIntent<Unlisted, false>,
    // @ts-expect-error solana is not listed
    service.vaultSwap<Unlisted>,
    // @ts-expect-error solana is not listed
    service.getApprovalStrategy<Unlisted>,
    // @ts-expect-error solana is not listed
    service.vaultSwapWithApproval<Unlisted>,
    // @ts-expect-error solana is not listed
    service.isPositionFundingAllowanceValid<Unlisted>,
    // @ts-expect-error solana is not listed
    service.approvePositionFunding<Unlisted>,
    // @ts-expect-error solana is not listed
    service.openPosition<Unlisted>,
    // @ts-expect-error solana is not listed
    service.openPositionFromDebtToken<Unlisted>,
    // @ts-expect-error solana is not listed
    service.openLeveragePosition<Unlisted>,
    // @ts-expect-error solana is not listed
    service.submitLeveragePositionIntent<Unlisted>,
    // @ts-expect-error solana is not listed
    service.runLeveragePositionOperation<Unlisted>,
    // @ts-expect-error solana is not listed
    service.operatePosition<Unlisted>,
  ];
  expect(refused).toHaveLength(12);
});

it('types the chain field of the parameter by that chain, so a call with an unlisted chain does not compile', () => {
  const chainOfTheCall: true[] = [
    true satisfies Same<ActingChain<Parameters<typeof service.createVaultIntent<Listed, false>>[0]>, Listed>,
    true satisfies Same<ActingChain<Parameters<typeof service.vaultSwap<Listed>>[0]>, Listed>,
    true satisfies Same<ActingChain<Parameters<typeof service.getApprovalStrategy<Listed>>[0]>, Listed>,
    true satisfies Same<ActingChain<Parameters<typeof service.vaultSwapWithApproval<Listed>>[0]>, Listed>,
    true satisfies Same<ActingChain<Parameters<typeof service.isPositionFundingAllowanceValid<Listed>>[0]>, Listed>,
    true satisfies Same<ActingChain<Parameters<typeof service.approvePositionFunding<Listed>>[0]>, Listed>,
    true satisfies Same<ActingChain<Parameters<typeof service.openPosition<Listed>>[0]>, Listed>,
    true satisfies Same<ActingChain<Parameters<typeof service.openPositionFromDebtToken<Listed>>[0]>, Listed>,
    true satisfies Same<ActingChain<Parameters<typeof service.openLeveragePosition<Listed>>[0]>, Listed>,
    true satisfies Same<ActingChain<Parameters<typeof service.submitLeveragePositionIntent<Listed>>[0]>, Listed>,
    true satisfies Same<ActingChain<Parameters<typeof service.runLeveragePositionOperation<Listed>>[0]>, Listed>,
    true satisfies Same<ActingChain<Parameters<typeof service.operatePosition<Listed>>[0]>, Listed>,
  ];
  expect(chainOfTheCall).toHaveLength(12);
});

it('delivers to a chain whose chain type is not listed', () => {
  const destination: Parameters<typeof service.vaultSwap<Listed>>[0]['params']['dstChainKey'] =
    ChainKeys.SOLANA_MAINNET;
  expect(destination).toBe(ChainKeys.SOLANA_MAINNET);
});

it('takes the payload that `deposit` builds for a listed chain', () => {
  const depositThenSwap = async (
    deposit: LeverageYieldSwapDepositParams<Listed>,
    walletProvider: VaultSwapActionParams<Listed>['walletProvider'],
  ) => {
    const built = await service.deposit(deposit);
    return built.ok ? service.vaultSwap({ ...built.value, walletProvider }) : built;
  };
  expect(depositThenSwap).toBeTypeOf('function');
});
