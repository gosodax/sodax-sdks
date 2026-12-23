import { type Address, encodeFunctionData, type Hex, zeroAddress } from 'viem';
import { modifyLiquiditiesAbi } from './abis.js';
import {
  CL_DECREASE_LIQUIDITY,
  CL_INCREASE_LIQUIDITY,
  CL_MINT_POSITION,
  closePair,
  type EncodedAction,
  encodeAction,
  encodePlan,
  settlePair,
} from './actions.js';
import { encodeCLPoolParameters } from './poolParameters.js';
import type { CLPositionConfig, PoolKey } from './types.js';

const encodeCLPositionModifyLiquidities = (actions: EncodedAction[], deadline: bigint): Hex =>
  encodeFunctionData({
    abi: [modifyLiquiditiesAbi],
    functionName: 'modifyLiquidities',
    args: [encodePlan(actions), deadline],
  });

/** Mints a CL position for `recipient`, paid from the caller. */
export const encodeCLPositionManagerMintCalldata = (
  positionConfig: CLPositionConfig,
  liquidity: bigint,
  recipient: Address,
  amount0Max: bigint,
  amount1Max: bigint,
  deadline: bigint,
  hookData: Hex = '0x',
): Hex => {
  const { poolKey } = positionConfig;
  const encodedPositionConfig = {
    ...positionConfig,
    poolKey: {
      ...poolKey,
      hooks: poolKey.hooks ?? zeroAddress,
      parameters: encodeCLPoolParameters(poolKey.parameters),
    },
  };
  return encodeCLPositionModifyLiquidities(
    [
      encodeAction(CL_MINT_POSITION, [encodedPositionConfig, liquidity, amount0Max, amount1Max, recipient, hookData]),
      ...settlePair(poolKey, recipient),
    ],
    deadline,
  );
};

/** Adds liquidity to position `tokenId`, paid from the caller. */
export const encodeCLPositionManagerIncreaseLiquidityCalldata = (
  tokenId: bigint,
  positionConfig: CLPositionConfig,
  liquidity: bigint,
  amount0Max: bigint,
  amount1Max: bigint,
  recipient: Address,
  hookData: Hex = '0x',
  deadline: bigint,
): Hex => {
  return encodeCLPositionModifyLiquidities(
    [
      encodeAction(CL_INCREASE_LIQUIDITY, [tokenId, liquidity, amount0Max, amount1Max, hookData]),
      ...settlePair(positionConfig.poolKey, recipient),
    ],
    deadline,
  );
};

/** Removes liquidity from position `tokenId` (zero liquidity collects fees), paid out to the caller. */
export const encodeCLPositionManagerDecreaseLiquidityCalldata = ({
  tokenId,
  poolKey,
  liquidity,
  amount0Min,
  amount1Min,
  hookData,
  deadline,
}: {
  tokenId: bigint;
  poolKey: PoolKey<'CL'>;
  liquidity: bigint;
  amount0Min: bigint;
  amount1Min: bigint;
  hookData?: Hex;
  deadline: bigint;
}): Hex => {
  return encodeCLPositionModifyLiquidities(
    [
      encodeAction(CL_DECREASE_LIQUIDITY, [tokenId, liquidity, amount0Min, amount1Min, hookData ?? '0x']),
      ...closePair(poolKey),
    ],
    deadline,
  );
};
