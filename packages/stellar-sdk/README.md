# @sodax/stellar-sdk

Private workspace package, never published and never installed directly. It holds the slice of
[`@stellar/stellar-sdk`](https://github.com/stellar/js-stellar-sdk) and
[`@creit.tech/stellar-wallets-kit`](https://github.com/Creit-Tech/Stellar-Wallets-Kit) that SODAX uses.
`@sodax/sdk`, `@sodax/wallet-sdk-core` and `@sodax/wallet-sdk-react` bundle it at build time, so
applications get it through those packages.

Importing it costs nothing until something is used: the build marks everything that runs on import as pure, and
`test/tree-shaking.test.ts` bundles each entry to check.

`@noble/*` resolves to the exact versions viem pins (the catalog in [`pnpm-workspace.yaml`](https://github.com/gosodax/sodax-sdks/blob/main/pnpm-workspace.yaml)), so an app gets one copy. Their import paths have no `.js` suffix.

Keep only what SODAX uses: `pnpm check:knip`, run from the repository root after `pnpm build:packages`, fails on a file or export nothing here uses.

- What was copied and changed: [`NOTICE`](https://github.com/gosodax/sodax-sdks/blob/main/packages/stellar-sdk/NOTICE)
- Upstream versions and commits: the `upstream` field of [`package.json`](https://github.com/gosodax/sodax-sdks/blob/main/packages/stellar-sdk/package.json)
- Working on it: [`AGENTS.md`](https://github.com/gosodax/sodax-sdks/blob/main/packages/stellar-sdk/AGENTS.md)
- Upgrading from v2: [Stellar dependencies replaced](https://github.com/gosodax/sodax-sdks/blob/main/packages/sdk/docs/MIGRATION_V2_TO_V3.md#stellar-dependencies-replaced)

Licensed under Apache-2.0 (Stellar SDK code) and MIT (Stellar Wallets Kit code); see
[`LICENSE`](https://github.com/gosodax/sodax-sdks/blob/main/packages/stellar-sdk/LICENSE) and
[`src/vendor/stellar-wallets-kit/LICENSE`](https://github.com/gosodax/sodax-sdks/blob/main/packages/stellar-sdk/src/vendor/stellar-wallets-kit/LICENSE).
