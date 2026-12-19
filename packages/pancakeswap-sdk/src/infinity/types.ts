import type { Address, Hex } from 'viem';

/** Hook callbacks a pool's hook contract registers; a key set to true is registered. */
export type HooksRegistration = {
  beforeInitialize?: boolean;
  afterInitialize?: boolean;
  beforeAddLiquidity?: boolean;
  afterAddLiquidity?: boolean;
  beforeRemoveLiquidity?: boolean;
  afterRemoveLiquidity?: boolean;
  beforeSwap?: boolean;
  afterSwap?: boolean;
  beforeDonate?: boolean;
  afterDonate?: boolean;
  beforeSwapReturnsDelta?: boolean;
  afterSwapReturnsDelta?: boolean;
  afterMintReturnsDelta?: boolean;
  afterBurnReturnsDelta?: boolean;
};

export type CLPoolParameter = {
  hooksRegistration?: HooksRegistration;
  tickSpacing: number;
};

export type BinPoolParameter = {
  hooksRegistration?: HooksRegistration;
  binStep: number;
};

export type PoolType = 'CL' | 'Bin';

/** A decoded Infinity pool key; `parameters` is the pool-type specific part of the on-chain `bytes32`. */
export type PoolKey<TPoolType extends PoolType = PoolType> = {
  currency0: Address;
  currency1: Address;
  /** Zero address when the pool has no hooks. */
  hooks?: Address;
  poolManager: Address;
  fee: number;
  parameters: TPoolType extends 'CL'
    ? CLPoolParameter
    : TPoolType extends 'Bin'
      ? BinPoolParameter
      : CLPoolParameter | BinPoolParameter;
};

/** The on-chain `PoolKey` struct. */
export type EncodedPoolKey = {
  currency0: Address;
  currency1: Address;
  hooks: Address;
  poolManager: Address;
  fee: number;
  parameters: Hex;
};

export type CLPositionConfig = {
  poolKey: PoolKey<'CL'>;
  tickLower: number;
  tickUpper: number;
};
