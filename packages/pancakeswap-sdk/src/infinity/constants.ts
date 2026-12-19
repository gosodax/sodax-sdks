import type { HooksRegistration } from './types.js';

export enum ACTIONS {
  CL_INCREASE_LIQUIDITY = 0x00,
  CL_DECREASE_LIQUIDITY = 0x01,
  CL_MINT_POSITION = 0x02,
  SETTLE_PAIR = 0x0d,
  CLOSE_CURRENCY = 0x12,
  SWEEP = 0x14,
}

export const HOOKS_REGISTRATION_OFFSET: Record<keyof HooksRegistration, number> = {
  beforeInitialize: 0,
  afterInitialize: 1,
  beforeAddLiquidity: 2,
  afterAddLiquidity: 3,
  beforeRemoveLiquidity: 4,
  afterRemoveLiquidity: 5,
  beforeSwap: 6,
  afterSwap: 7,
  beforeDonate: 8,
  afterDonate: 9,
  beforeSwapReturnsDelta: 10,
  afterSwapReturnsDelta: 11,
  afterMintReturnsDelta: 12,
  afterBurnReturnsDelta: 13,
};
