import type { HooksRegistration } from './types.js';

export enum ACTIONS {
  CL_INCREASE_LIQUIDITY = 0x00,
  CL_DECREASE_LIQUIDITY = 0x01,
  CL_MINT_POSITION = 0x02,
  SETTLE_PAIR = 0x0d,
  CLOSE_CURRENCY = 0x12,
  SWEEP = 0x14,
}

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
