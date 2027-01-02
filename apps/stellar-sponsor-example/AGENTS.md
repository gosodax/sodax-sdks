# apps/stellar-sponsor-example

Reference app for sponsored Stellar account activation with `@sodax/dapp-kit`: the runnable side of `packages/sdk/docs/SPONSORING.md`. `#/showcase` is the journey an integrator copies; `#/lab` runs every failure offline against `pnpm mock-sponsoring`. Setup is in the [README](README.md).

## The journey

- Activation lets an account receive, not send: it starts with no XLM. So the order is activate, receive XLM, add trustlines. `lib/journey.ts` takes that order from `resolveStellarGate`.
- `alreadyActive` is a success. Never show it as a failure.
- The showcase calls the hooks one by one to teach them, and because `useStellarGate`'s `activate()` drops `onSignatureRequired`. A product app should call `useStellarGate`.
- Measure what an account can afford with `availableBalanceStroops`, and show `status.trustlineMinXlmStroops`. The exported constant is only a fallback for the live base reserve.
- Read `isLoading`, not `isPending`: a disabled query stays pending forever. An amount of `0n` disables the trustline check, which leaves the gate unresolved.
- Ask `sodax.spoke.stellar.requiresTrustline` whether a token is exempt; never compare symbols. Trustline amounts have 7 decimals whatever the token has.

## Real money and the lab

- A successful activation on mainnet spends real XLM. The lab holds a mainnet switch, so it ships only in dev or with `VITE_ENABLE_LAB=true`.
- Soroban is not mocked. With mock Horizon on, a trustline write would reach mainnet, so `resolved.blocksSpokeWrites` disables it.
- Trim user-entered base URLs with `normalizeBaseUrl` before comparing them. Otherwise a trailing slash reaches mainnet without the REAL MAINNET banner.
- The lab changes the SDK's Horizon client and deliberately not the wallet layer's: remounting `SodaxWalletProvider` would disconnect the wallet.
- When the target changes, clear the one live React Query client. Its keys carry no base URL, and mounted hooks ignore a swapped `client` prop.
- The mock must send `Vary: x-mock-scenario`, or the browser cache replays the previous scenario. `setHeaders` cannot unset a header: clear a scenario by sending an empty value.
- With the mock stopped, Vite's proxy answers 500 and every scenario reports `contactOperator`. Timeouts and transport failures share one class; tell them apart by message.
- Expectations in `lab/scenarios.ts` are written by hand on purpose. Deriving them from `classifySponsorError` would test nothing.
