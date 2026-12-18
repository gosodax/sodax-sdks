---
title: "SDKs"
sidebarTitle: "Overview"
description: Software development kits available to the integrators.
icon: screwdriver-wrench
---

Use these package references to look up TypeScript methods, types, and configuration.
For a first integration, start with [Your first swap](/quickstart); for a specific task, use
[How To](/developers/how-to). Choose a [product](/) before selecting packages if you are still exploring.

<Note>
  **Building with an AI coding agent?** Install [`@sodax/skills`](/ai-integration-guide) so it writes
  v2-correct code against these packages, and add the [SODAX MCP](/sodax-mcp) so it can read the
  live chain and token lists, quote a real pair, and search these docs as it goes.
</Note>

**1. The Foundation:** [sdk](/developers/packages/foundation/sdk/index)

This is the core logic layer that powers the entire ecosystem. It provides the raw functional modules required to build with SODAX programmatically.

* **Functional Modules:**
  * `Swaps`: Quote and execute cross-network intents. SODAX routes and settles; solvers fill.
  * `Lend/Borrow`: Interact directly with the SODAX money market logic.
  * `Leverage Yield`: Leveraged yield vaults on the Sonic hub.
  * `Bridge`: Core bridging primitives for asset transfer.
  * `Staking`: Management of SODA staking and governance positions.
  * `Migration`: Utilities for migrating legacy bnUSD to the new bnUSD.
* **Tooling Modules:**
  * `Backend API`: Provides useful data points for each feature
  * `Intent Relay API`: Direct access to the intent propagation network.

**2. The Connection Layer**

Sitting above the core SDK, this package manages the complexity of connecting user wallets across heterogeneous chains (EVM, SVM, non-EVM). It is available in two flavors:

* [wallet-sdk-core](/developers/packages/connection/wallet-sdk-core) **Core (TypeScript)**: A pure TypeScript implementation of wallet providers. Use this if you are building a custom frontend framework or a non-React application.
* [wallet-sdk-react](/developers/packages/connection/wallet-sdk-react) **React Adapter**: An opinionated wrapper optimized for React applications, providing pre-built context providers and state management for wallet connections.

**3. The Experience Layer:** [dapp-kit](/developers/packages/experience/dapp-kit)

The highest-level layer. A React hooks library, with `SodaxProvider` (the required outermost wrapper) and utils, that wraps `@sodax/sdk` with React Query into feature-organized hooks.
Used alongside [`@sodax/wallet-sdk-react`](/developers/packages/connection/wallet-sdk-react) for wallet connection (no direct dependency — shared types come from `@sodax/sdk`).
