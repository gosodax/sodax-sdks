# @sodax/pancakeswap-sdk

Private workspace package, never published. It holds the concentrated-liquidity helpers `@sodax/sdk` uses from the PancakeSwap SDKs, so the SDK no longer installs `@pancakeswap/*`:

- `Token` and `Price`, with the same `toSignificant` / `toFixed` output as `@pancakeswap/swap-sdk-core`
- `getSqrtRatioAtTick`, `getTickAtSqrtRatio`, `getToken0Amount`, `getToken1Amount`, `maxLiquidityForAmount0Precise`, `maxLiquidityForAmount1`, `maxLiquidityForAmounts`, `tickToPrice`, `sqrtRatioX96ToPrice` from `@pancakeswap/v3-sdk`
- `getPoolId`, `decodePoolKey`, the CL position-manager mint / increase / decrease calldata encoders and the `CLPoolManager` / `CLPositionManager` ABI entries from `@pancakeswap/infinity-sdk`

`@sodax/sdk` bundles it, so integrators install nothing from it. The upstream versions are in `package.json` under `upstream`, and the differences from upstream are in [`NOTICE`](NOTICE). Maintainer notes are in [`AGENTS.md`](AGENTS.md).
