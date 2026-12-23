/** The fields of the on-chain `PoolKey` struct. */
export const POOL_KEY_COMPONENTS = [
  { name: 'currency0', type: 'address' },
  { name: 'currency1', type: 'address' },
  { name: 'hooks', type: 'address' },
  { name: 'poolManager', type: 'address' },
  { name: 'fee', type: 'uint24' },
  { name: 'parameters', type: 'bytes32' },
] as const;

/** The CLPoolManager entries SODAX reads: pool state by pool id. */
export const CLPoolManagerAbi = [
  {
    type: 'function',
    name: 'getFeeGrowthGlobals',
    inputs: [
      {
        name: 'id',
        type: 'bytes32',
        internalType: 'PoolId',
      },
    ],
    outputs: [
      {
        name: 'feeGrowthGlobal0x128',
        type: 'uint256',
        internalType: 'uint256',
      },
      {
        name: 'feeGrowthGlobal1x128',
        type: 'uint256',
        internalType: 'uint256',
      },
    ],
    stateMutability: 'view',
  },
  {
    type: 'function',
    name: 'getPoolTickInfo',
    inputs: [
      {
        name: 'id',
        type: 'bytes32',
        internalType: 'PoolId',
      },
      {
        name: 'tick',
        type: 'int24',
        internalType: 'int24',
      },
    ],
    outputs: [
      {
        name: '',
        type: 'tuple',
        internalType: 'struct Tick.Info',
        components: [
          {
            name: 'liquidityGross',
            type: 'uint128',
            internalType: 'uint128',
          },
          {
            name: 'liquidityNet',
            type: 'int128',
            internalType: 'int128',
          },
          {
            name: 'feeGrowthOutside0X128',
            type: 'uint256',
            internalType: 'uint256',
          },
          {
            name: 'feeGrowthOutside1X128',
            type: 'uint256',
            internalType: 'uint256',
          },
        ],
      },
    ],
    stateMutability: 'view',
  },
  {
    type: 'function',
    name: 'getSlot0',
    inputs: [
      {
        name: 'id',
        type: 'bytes32',
        internalType: 'PoolId',
      },
    ],
    outputs: [
      {
        name: 'sqrtPriceX96',
        type: 'uint160',
        internalType: 'uint160',
      },
      {
        name: 'tick',
        type: 'int24',
        internalType: 'int24',
      },
      {
        name: 'protocolFee',
        type: 'uint24',
        internalType: 'uint24',
      },
      {
        name: 'lpFee',
        type: 'uint24',
        internalType: 'uint24',
      },
    ],
    stateMutability: 'view',
  },
] as const;

/** On its own, so the calldata encoders do not bundle the read entries. */
export const modifyLiquiditiesAbi = {
  type: 'function',
  name: 'modifyLiquidities',
  inputs: [
    {
      name: 'payload',
      type: 'bytes',
      internalType: 'bytes',
    },
    {
      name: 'deadline',
      type: 'uint256',
      internalType: 'uint256',
    },
  ],
  outputs: [],
  stateMutability: 'payable',
} as const;

/** The CLPositionManager entries SODAX uses: position reads, the mint event and `modifyLiquidities`. */
export const CLPositionManagerAbi = [
  {
    type: 'event',
    name: 'MintPosition',
    inputs: [
      {
        name: 'tokenId',
        type: 'uint256',
        indexed: true,
        internalType: 'uint256',
      },
    ],
    anonymous: false,
  },
  modifyLiquiditiesAbi,
  {
    type: 'function',
    name: 'positions',
    inputs: [
      {
        name: 'tokenId',
        type: 'uint256',
        internalType: 'uint256',
      },
    ],
    outputs: [
      {
        name: 'poolKey',
        type: 'tuple',
        internalType: 'struct PoolKey',
        components: [
          {
            name: 'currency0',
            type: 'address',
            internalType: 'Currency',
          },
          {
            name: 'currency1',
            type: 'address',
            internalType: 'Currency',
          },
          {
            name: 'hooks',
            type: 'address',
            internalType: 'contract IHooks',
          },
          {
            name: 'poolManager',
            type: 'address',
            internalType: 'contract IPoolManager',
          },
          {
            name: 'fee',
            type: 'uint24',
            internalType: 'uint24',
          },
          {
            name: 'parameters',
            type: 'bytes32',
            internalType: 'bytes32',
          },
        ],
      },
      {
        name: 'tickLower',
        type: 'int24',
        internalType: 'int24',
      },
      {
        name: 'tickUpper',
        type: 'int24',
        internalType: 'int24',
      },
      {
        name: 'liquidity',
        type: 'uint128',
        internalType: 'uint128',
      },
      {
        name: 'feeGrowthInside0LastX128',
        type: 'uint256',
        internalType: 'uint256',
      },
      {
        name: 'feeGrowthInside1LastX128',
        type: 'uint256',
        internalType: 'uint256',
      },
      {
        name: '_subscriber',
        type: 'address',
        internalType: 'contract ICLSubscriber',
      },
    ],
    stateMutability: 'view',
  },
] as const;
