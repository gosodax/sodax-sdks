# packages/pancakeswap-sdk

Private workspace package (`"private": true`, never published): the concentrated-liquidity helpers `@sodax/sdk` uses from the PancakeSwap SDKs (`@pancakeswap/swap-sdk-core`, `@pancakeswap/v3-sdk`, `@pancakeswap/infinity-sdk`). The upstream versions it was taken from are in `package.json` under `upstream`; their npm releases publish no source commit, so `commit` is `null` and the port is pinned to the npm tarball versions.

## How it ships

- `@sodax/sdk` lists it as a `workspace:*` **devDependency**, bundles it with tsup `noExternal`, and inlines its declarations by mapping it to `src/` in `dts.compilerOptions.paths`. The SDK dist must never import `@sodax/pancakeswap-sdk`.
- Its only runtime dependency is `viem`, which `@sodax/sdk` already declares.
- Three areas: `src/core` (`Token`, `Price`, `Fraction` with upstream's `toSignificant` / `toFixed` output), `src/v3` (tick, liquidity and position math), `src/infinity` (pool keys, pool ids, CL position-manager calldata and the ABI entries the SDK reads).

## Rules

- Add code only when a SODAX package needs it. Port it from the upstream versions in `package.json`, keep upstream behaviour, and record any intentional difference in `NOTICE`.
- `test/parity.test.ts` compares formatting, math, prices, pool ids and calldata with fixtures captured from upstream (`node scripts/capture-fixtures.mjs <dir with the @pancakeswap packages installed>`, then `pnpm pretty`). A parity failure is a bug here, not a fixture to update.

## Commands

```bash
pnpm build && pnpm checkTs && pnpm test && pnpm lint && pnpm check:knip
```
