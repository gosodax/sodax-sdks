# packages/wallet-sdk-react

React wallet state over `wallet-sdk-core`: connect, disconnect, sign, account lookup and headless wallet-modal primitives. Each chain type is one entry, `<chain>Wallets` in `src/xchains/<chain>/wallets.ts`; `useXWalletStore.ts` is the store, and `ChainMeta` in `src/types/config.ts` is what config types derive from.

## Rules

- Add chain-type behaviour to the chain type's `wallets.ts` entry, not to switch statements elsewhere.
- An app's bundle holds only the chain types it lists. So only a chain's own folders and `chainRegistry.ts` may value-import an entry or a concrete chain class, and only `SodaxWalletProvider.tsx` may import `chainRegistry.ts`. Hooks and the store read entries from the store. `pnpm check:app-bundles` checks it.
- `SodaxWalletProvider` and `SodaxChainWalletsProvider` must behave the same for the same chain types and settings: shared behaviour goes in `MountedWallets.tsx`.
- Chains whose native SDK needs React context use a Provider/Hydrator/Actions trio in `src/providers/<chain>/`. Only the Hydrator writes connection state and wallet providers; Actions trigger native calls and never write connection state.
- Generic public hooks read the store or registered chain actions, never a native chain SDK hook.
- Persisted state must stay compatible with what users already have in storage, unless the task includes a migration.
- Concrete chain classes ship only through `@sodax/wallet-sdk-react/xchains/<chain>`. Exporting one from `src/index.ts` is a public API decision.
- Keep connector ids and install metadata stable.
- EVM is one logical connection across all configured EVM networks, in the store, in disconnect and in the modal.
- WalletConnect filtering belongs in `walletConnect.qrModalOptions`. Do not branch on specific wallets in modal primitives.
- Wallet-modal primitives stay headless, discriminate on `state.kind` and surface raw `Error` objects. `apps/wallet-modal-example` is the reference.
- Only `src/privy/` may value-import `@privy-io/react-auth`, an optional peer. Before changing Privy connect, disconnect or restore, read the comments in `privyConnector.ts` and `runtime.ts`: the ordering there prevents wiped connections, duplicate wallets and signing as the previous user.
- Only `src/solana-wallet-adapter/` may value-import `@solana/wallet-adapter-react`, an optional peer. It feeds the app's own Solana hooks through `src/providers/solana/contextBridge.ts`.

New chain: use the `add-chain` skill (`.claude/skills/add-chain/`). New wallet for an existing chain: use `add-wallet-provider` (`.claude/skills/add-wallet-provider/`).

`README.md` is published to docs.sodax.com without this package's `docs/`, so its in-repo links must be absolute GitHub URLs (`pnpm check:doc-links`). Links between the `docs/**` guides stay relative.
