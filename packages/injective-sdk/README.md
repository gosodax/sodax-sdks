# @sodax/injective-sdk

Private workspace package: never published to npm and never installed directly. It holds the subset of Injective's [injective-ts](https://github.com/InjectiveLabs/injective-ts) that SODAX uses, and is bundled into [`@sodax/sdk`](https://github.com/gosodax/sodax-sdks/blob/main/packages/sdk/README.md), [`@sodax/wallet-sdk-core`](https://github.com/gosodax/sodax-sdks/blob/main/packages/wallet-sdk-core/README.md) and [`@sodax/wallet-sdk-react`](https://github.com/gosodax/sodax-sdks/blob/main/packages/wallet-sdk-react/README.md). Use those packages instead.

Unused code does not ship: an app that imports only another chain's part of those packages carries none of this one. `test/tree-shaking.test.ts` checks that on the compiled output.

The upstream release it was ported from is recorded under `upstream` in [`package.json`](https://github.com/gosodax/sodax-sdks/blob/main/packages/injective-sdk/package.json), and every change from upstream is listed in [`NOTICE`](https://github.com/gosodax/sodax-sdks/blob/main/packages/injective-sdk/NOTICE). Contributor rules are in [`AGENTS.md`](https://github.com/gosodax/sodax-sdks/blob/main/packages/injective-sdk/AGENTS.md).

Licensed under Apache-2.0; see [`LICENSE`](https://github.com/gosodax/sodax-sdks/blob/main/packages/injective-sdk/LICENSE).
