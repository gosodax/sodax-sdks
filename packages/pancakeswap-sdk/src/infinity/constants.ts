import type { HooksRegistration } from './types.js';

/** Hook flags in bit order: a key's index is its offset in the encoded hooks registration. */
export const HOOKS_REGISTRATION_KEYS = [
  'beforeInitialize',
  'afterInitialize',
  'beforeAddLiquidity',
  'afterAddLiquidity',
  'beforeRemoveLiquidity',
  'afterRemoveLiquidity',
  'beforeSwap',
  'afterSwap',
  'beforeDonate',
  'afterDonate',
  'beforeSwapReturnsDelta',
  'afterSwapReturnsDelta',
  'afterMintReturnsDelta',
  'afterBurnReturnsDelta',
] as const satisfies readonly (keyof HooksRegistration)[];
