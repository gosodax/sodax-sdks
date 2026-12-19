import { type Address, encodeFunctionData, type Hex, zeroAddress } from 'viem';
import { CLPositionManagerAbi } from './abis.js';
import { ActionsPlanner } from './ActionsPlanner.js';
import { ACTIONS } from './constants.js';
import { encodeCLPoolParameters } from './poolParameters.js';
import type { CLPositionConfig, PoolKey } from './types.js';

const encodeCLPositionModifyLiquidities = (calls: Hex, deadline: bigint): Hex =>
  encodeFunctionData({ abi: CLPositionManagerAbi, functionName: 'modifyLiquidities', args: [calls, deadline] });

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
  const planner = new ActionsPlanner();
  const { poolKey } = positionConfig;
  const encodedPositionConfig = {
    ...positionConfig,
    poolKey: {
      ...poolKey,
      hooks: poolKey.hooks ?? zeroAddress,
      parameters: encodeCLPoolParameters(poolKey.parameters),
    },
  };
  planner.add(ACTIONS.CL_MINT_POSITION, [
    encodedPositionConfig,
    liquidity,
    amount0Max,
    amount1Max,
    recipient,
    hookData,
  ]);
  const calls = planner.finalizeModifyLiquidityWithSettlePair(poolKey, recipient);
  return encodeCLPositionModifyLiquidities(calls, deadline);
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
  const planner = new ActionsPlanner();
  planner.add(ACTIONS.CL_INCREASE_LIQUIDITY, [tokenId, liquidity, amount0Max, amount1Max, hookData]);
  const calls = planner.finalizeModifyLiquidityWithSettlePair(positionConfig.poolKey, recipient);
  return encodeCLPositionModifyLiquidities(calls, deadline);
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
  const planner = new ActionsPlanner();
  planner.add(ACTIONS.CL_DECREASE_LIQUIDITY, [tokenId, liquidity, amount0Min, amount1Min, hookData ?? '0x']);
  const calls = planner.finalizeModifyLiquidityWithClose(poolKey);
  return encodeCLPositionModifyLiquidities(calls, deadline);
};
