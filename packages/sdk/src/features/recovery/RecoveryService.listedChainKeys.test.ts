// The chain a `sodax.recovery` call acts on, as the compiler sees it. `pnpm checkTs` is the check: nothing here is called.
import type { ChainKeys, SpokeChainKey } from '@sodax/types';
import { expect, it } from 'vitest';
import { Sodax } from '../../Sodax.js';
import { chains, features } from '../../all.js';
import type { ActingChain, Same } from '../../test-utils/typeTests.js';

const service = new Sodax({ chains: { evm: chains.evm }, features: { recovery: features.recovery } }).recovery;
const everything = new Sodax({ chains, features }).recovery;

type Listed = typeof ChainKeys.BASE_MAINNET;
type Hub = typeof ChainKeys.SONIC_MAINNET;
type Unlisted = typeof ChainKeys.SOLANA_MAINNET;

it('takes a listed chain, the hub, and any chain where everything is listed', () => {
  const accepted = [
    [
      service.withdrawHubAsset<Listed, false>,
      service.withdrawHubAsset<Hub, false>,
      everything.withdrawHubAsset<SpokeChainKey, false>,
    ],
  ];
  expect(accepted).toHaveLength(1);
});

it('refuses a chain whose chain type is not listed', () => {
  const refused = [
    // @ts-expect-error solana is not listed
    service.withdrawHubAsset<Unlisted, false>,
  ];
  expect(refused).toHaveLength(1);
});

it('types the chain field of the parameter by that chain, so a call with an unlisted chain does not compile', () => {
  const chainOfTheCall: true[] = [
    true satisfies Same<ActingChain<Parameters<typeof service.withdrawHubAsset<Listed, false>>[0]>, Listed>,
  ];
  expect(chainOfTheCall).toHaveLength(1);
});
