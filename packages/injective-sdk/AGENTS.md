# packages/injective-sdk

Private workspace package (`"private": true`, never published): the subset of Injective's [injective-ts](https://github.com/InjectiveLabs/injective-ts) that SODAX packages use. The upstream version and commit it was taken from are in `package.json` under `upstream`.

## How it ships

- `@sodax/sdk`, `@sodax/wallet-sdk-core` and `@sodax/wallet-sdk-react` list it as a `workspace:*` **devDependency**, bundle it with tsup `noExternal`, and inline its declarations by mapping it to `src/` in `dts.compilerOptions.paths`. A consumer dist must never import `@sodax/injective-sdk`.
- Its runtime dependencies must be declared by each consumer that bundles code reaching them; keep the catalog entries shared.
- Two entries: `.` (keys, tx building, gRPC/REST clients, `MsgBroadcasterWithPk`, protos) and `./wallet` (browser `WalletStrategy` and `MsgBroadcaster`).

## Rules

- Add code only when a SODAX package needs it. Copy it from the upstream version in `package.json`, keep upstream behaviour, and record any intentional difference in `NOTICE`.
- `src/proto/` is generated: change `scripts/generate-protos.mjs` and rerun it (`node scripts/generate-protos.mjs <dir containing the @injectivelabs proto packages>`, then `pnpm pretty`). Never hand-edit the output.
- `test/parity.test.ts` replays `test/fixtures/cases.json` against each `test/fixtures/upstream-<version>.json`, captured by `node scripts/capture-fixtures.mjs <dir>` from upstream packages installed outside the repo. A parity failure is a bug here, not a fixture to update.

## Commands

```bash
pnpm build && pnpm checkTs && pnpm test && pnpm lint && pnpm check:knip
```
