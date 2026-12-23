import { type AbiParameter, type Address, concat, encodeAbiParameters, type Hex, toHex, zeroAddress } from 'viem';
import { POOL_KEY_COMPONENTS } from './abis.js';
import type { PoolKey } from './types.js';

type Action<TInputs extends readonly AbiParameter[]> = { id: number; inputs: TInputs };

export type EncodedAction = { id: number; params: Hex };

/** One constant per action, so an encoder bundles only the actions it sends. */
export const CL_INCREASE_LIQUIDITY = {
  id: 0x00,
  inputs: [
    { name: 'tokenId', type: 'uint256' },
    { name: 'liquidity', type: 'uint128' },
    { name: 'amount0Max', type: 'uint128' },
    { name: 'amount1Max', type: 'uint128' },
    { name: 'hookData', type: 'bytes' },
  ],
} as const;

export const CL_DECREASE_LIQUIDITY = {
  id: 0x01,
  inputs: [
    { name: 'tokenId', type: 'uint256' },
    { name: 'liquidity', type: 'uint128' },
    { name: 'amount0Min', type: 'uint128' },
    { name: 'amount1Min', type: 'uint128' },
    { name: 'hookData', type: 'bytes' },
  ],
} as const;

export const CL_MINT_POSITION = {
  id: 0x02,
  inputs: [
    {
      name: 'positionConfig',
      type: 'tuple',
      components: [
        { name: 'poolKey', type: 'tuple', components: POOL_KEY_COMPONENTS },
        { name: 'tickLower', type: 'int24' },
        { name: 'tickUpper', type: 'int24' },
      ],
    },
    { name: 'liquidity', type: 'uint128' },
    { name: 'amount0Max', type: 'uint128' },
    { name: 'amount1Max', type: 'uint128' },
    { name: 'owner', type: 'address' },
    { name: 'hookData', type: 'bytes' },
  ],
} as const;

const SETTLE_PAIR = {
  id: 0x0d,
  inputs: [
    { name: 'currency0', type: 'address' },
    { name: 'currency1', type: 'address' },
  ],
} as const;

const CLOSE_CURRENCY = { id: 0x12, inputs: [{ name: 'currency', type: 'address' }] } as const;

const SWEEP = {
  id: 0x14,
  inputs: [
    { name: 'currency', type: 'address' },
    { name: 'to', type: 'address' },
  ],
} as const;

export const encodeAction = <const TInputs extends readonly AbiParameter[]>(
  { id, inputs }: Action<TInputs>,
  values: Parameters<typeof encodeAbiParameters<TInputs>>[1],
): EncodedAction => ({ id, params: encodeAbiParameters(inputs, values) });

/** Pays out both currencies to the caller; used for decrease liquidity. */
export const closePair = ({ currency0, currency1 }: PoolKey<'CL'>): EncodedAction[] => [
  encodeAction(CLOSE_CURRENCY, [currency0]),
  encodeAction(CLOSE_CURRENCY, [currency1]),
];

/** Pays both currencies from the caller; used for increase liquidity and mint. */
export const settlePair = ({ currency0, currency1 }: PoolKey<'CL'>, sweepRecipient: Address): EncodedAction[] => [
  encodeAction(SETTLE_PAIR, [currency0, currency1]),
  ...(currency0 === zeroAddress ? [encodeAction(SWEEP, [currency0, sweepRecipient])] : []),
];

/** The `abi.encode(bytes actions, bytes[] params)` payload of `modifyLiquidities`. */
export const encodePlan = (actions: EncodedAction[]): Hex =>
  encodeAbiParameters(
    [{ type: 'bytes' }, { type: 'bytes[]' }],
    [concat(actions.map(({ id }) => toHex(id, { size: 1 }))), actions.map(({ params }) => params)],
  );
