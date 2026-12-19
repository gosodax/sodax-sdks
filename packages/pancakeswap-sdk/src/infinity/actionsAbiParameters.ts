import { parseAbiParameters } from 'viem';
import { ACTIONS } from './constants.js';

const composeABIFragment = (structString: string, relatedStructs: readonly string[] = []): string[] =>
  [structString, ...relatedStructs].map(s => s.replace(/\n/g, '').trim());

const ABI_STRUCT_POOL_KEY = composeABIFragment(`
struct PoolKey {
  address currency0;
  address currency1;
  address hooks;
  address poolManager;
  uint24 fee;
  bytes32 parameters;
}`);

const ABI_STRUCT_POSITION_CONFIG = composeABIFragment(
  `
struct PositionConfig {
  PoolKey poolKey;
  int24 tickLower;
  int24 tickUpper;
}
`,
  ABI_STRUCT_POOL_KEY,
);

export const ACTIONS_ABI = {
  [ACTIONS.CL_INCREASE_LIQUIDITY]: parseAbiParameters([
    'uint256 tokenId, uint128 liquidity, uint128 amount0Max, uint128 amount1Max, bytes hookData',
    ...ABI_STRUCT_POSITION_CONFIG,
  ]),
  [ACTIONS.CL_DECREASE_LIQUIDITY]: parseAbiParameters(
    'uint256 tokenId, uint128 liquidity, uint128 amount0Min, uint128 amount1Min, bytes hookData',
  ),
  [ACTIONS.CL_MINT_POSITION]: parseAbiParameters([
    'PositionConfig positionConfig, uint128 liquidity, uint128 amount0Max, uint128 amount1Max, address owner, bytes hookData',
    ...ABI_STRUCT_POSITION_CONFIG,
  ]),
  [ACTIONS.SETTLE_PAIR]: parseAbiParameters('address currency0, address currency1'),
  [ACTIONS.CLOSE_CURRENCY]: parseAbiParameters('address currency'),
  [ACTIONS.SWEEP]: parseAbiParameters('address currency, address to'),
} as const;
