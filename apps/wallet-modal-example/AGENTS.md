# apps/wallet-modal-example

Shows that `@sodax/wallet-sdk-react` works alone: one component per wallet-modal primitive, mapped in the [README](README.md). When a primitive changes shape, update its component here.

- No `@sodax/sdk` or `@sodax/dapp-kit` (`check:dependency-boundaries` rejects them), no business logic and no theme. Registration, terms and routing belong to the app that copies this, at the `onConnected` callback in `WalletModal.tsx`.
- Node polyfills go in the Vite plugin config, not in app code.
