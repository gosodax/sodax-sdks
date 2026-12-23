# packages/solana-sdk

Private workspace package (`"private": true`, never published): the subset of [`@solana/web3.js`](https://github.com/solana-foundation/solana-web3.js), `@solana/spl-token` and Solana's [wallet adapter](https://github.com/anza-xyz/wallet-adapter) that SODAX packages use. The upstream versions and commits are in `package.json` under `upstream`.

## How it ships

- `@sodax/sdk`, `@sodax/wallet-sdk-core` and `@sodax/wallet-sdk-react` list it as a `workspace:*` **devDependency**, bundle it with tsup `noExternal`, and inline its declarations by mapping it to `src/` in `dts.compilerOptions.paths`. A consumer dist must never import `@sodax/solana-sdk`.
- Its runtime dependencies must be declared by each consumer that bundles code reaching them. `@solana/web3.js` and `@coral-xyz/anchor` are the exception: consumers declare them, and `@solana/wallet-adapter-react`, as **optional peers**, because only their types appear in the declarations. Keep those peer ranges at `*`: npm refuses to install next to any other version, optional or not.
- Entries: `.` (keys, transactions, tokens, RPC), `./wallet` (`Keypair`), `./react` (`useSolanaWallet`) and `./anchor`.

## Full upstream API, loaded on demand

- `src/on-demand/` holds the only runtime imports of web3.js and Anchor. `scripts/bundle-on-demand.mjs` inlines both into `dist/on-demand/`, and consumers need tsup `splitting: true` so these files stay out of their main file.
- `createConnection` (`src/connection.ts`) serves the calls SODAX makes itself and forwards every other `Connection` method to web3.js. `test/interop.test.ts` fails when web3.js gains a method that is not listed there.
- web3.js classes have private members, so TypeScript never accepts ours in their place. Return them through a type guard as the `InstalledWeb3Or` types in `src/web3-types.ts`, which fall back to a copy when the app has no web3.js or has version 3, a different library; never type a public value as one of our own classes when v2 typed it as web3.js's.
- `src/on-demand/rpc-websockets.ts` replaces the LGPL-licensed `rpc-websockets` that web3.js imports. Check the license of anything new that lands in `dist/on-demand/` and list it in `NOTICE`.

## Rules

- Add code only when a SODAX package needs it. Copy it from the upstream version in `package.json`, keep upstream behaviour, and record any intentional difference in `NOTICE`.
- `test/scenarios.ts` and `test/rpc-scenarios.ts` run the same inputs through upstream and this package. `scripts/capture-fixtures.mjs` records upstream's results in `test/fixtures/upstream.json`, and `test/parity.test.ts` compares. A parity failure is a bug here, not a fixture to update.
- Our keys, instructions and transactions must work inside the app's own web3.js, and the other way around (`test/interop.test.ts`).
- Import `Buffer` from `'buffer'`; never use the global.
- Run nothing on import: bundlers keep such code in every app, because this package ships inside one file per SDK. Mark a top-level call `/* @__PURE__ */`, wrapping nested calls in one function, or move it into the function that needs it. `test/tree-shaking.test.ts` fails otherwise.
- Keep `react` on the version `packages/wallet-sdk-react` tests with: two copies break its hook tests.

## Commands

```bash
pnpm build && pnpm checkTs && pnpm test && pnpm lint && pnpm check:knip
```
