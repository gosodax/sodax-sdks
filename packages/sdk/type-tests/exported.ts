// What an app can export. Compiled with `--declaration`, so a type its declaration file cannot name fails here.
import { Sodax, SpokeService } from '@sodax/sdk';
import { evm } from '@sodax/sdk/chains/evm';
import { SwapService, swaps } from '@sodax/sdk/features/swaps';

export const sodax = new Sodax({ chains: { evm }, features: { swaps } });
export const swapService = sodax.swaps;
export const spoke = sodax.spoke;
export const featureSpoke = sodax.swaps.spoke;
export const spokeByHand = new SpokeService(sodax);
export const constructors = { Sodax, SpokeService, SwapService };
