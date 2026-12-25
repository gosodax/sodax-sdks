# apps/node-cjs

CommonJS regression harness. The SODAX packages ship ES modules only; this app checks that a CommonJS TypeScript app can still compile against them and `require()` them.

Package name: `sodax-commonjs-test`. `package.json` has no `"type": "module"`, so TypeScript emits CommonJS under `"module": "nodenext"` — that's the whole point. Do not switch it to ESM. TypeScript is pinned to 5.8, the oldest version that lets such an app import ES modules (the migration guide promises it).

## Why this exists

Regression coverage for CJS consumers: when `@sodax/sdk` is consumed from CommonJS, neither the package nor its ESM-only dependencies may surface `ERR_PACKAGE_PATH_NOT_EXPORTED`, and no module may use top-level `await`, which `require()` rejects.

The single `src/index.ts` script loads `Sodax`, `EvmWalletProvider` and the two API clients, and reads `spokeChainConfig`. If any of those break under CJS, this app fails to build or run.

Keep it. Do not delete unless the underlying CJS-interop story changes.

## Run

```bash
cd apps/node-cjs
pnpm test       # tsc && node dist/index.js — this is the regression check
# or step-by-step:
pnpm build
pnpm start
```

Expected output: three `loaded` lines (SDK type, wallet provider type, Arbitrum chain name) and the two `*_MAINNET` key values. Any throw is a regression.

## Structure

```
src/index.ts   # the single CJS reproduction script — do not split or expand
```

## Scripts

```bash
pnpm build        # tsc
pnpm start        # node dist/index.js
pnpm test         # build + run (this is the regression check, runs in CI)
pnpm checkTs      # tsc --noEmit
pnpm lint / pretty
```

## Common pitfalls

- **Don't migrate to ESM.** The CommonJS output is load-bearing — the whole purpose is to verify CJS consumers work.
- **Don't expand scope.** This is a minimal regression repro, not a demo. Keep `src/index.ts` small; if you need to test new CJS-specific behavior, add another require/import to the same file rather than building out subdirectories.
- **Mock keys only.** The EVM private key in `index.ts` is a hardcoded mock. Do not replace it with a real one — this script doesn't broadcast.
