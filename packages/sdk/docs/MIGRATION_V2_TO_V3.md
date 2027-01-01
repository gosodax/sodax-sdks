# Migrating from v2 to v3

v3 keeps the v2 API except for the breaking changes listed here. Each section says what was removed or changed and what to do instead.

## ES modules only

`@sodax/sdk`, `@sodax/wallet-sdk-core`, `@sodax/swaps-api`, `@sodax/bridge-api` and `@sodax/libs` no longer ship CommonJS (`.cjs`) files. The other SODAX packages were already ES modules only. As in v2, `@sodax/dapp-kit` and `@sodax/wallet-sdk-react` can only be loaded with `import`, not with `require()`.

Nothing changes if your project uses ES modules or a bundler such as Vite, webpack, Next.js, Rollup or esbuild. `require('@sodax/sdk')` also keeps working and returns the same exports, because Node.js 22.12 and later, which SODAX already asks for, can `require()` an ES module.

| If your project | What to do |
| --- | --- |
| Is CommonJS TypeScript with `"module": "node16"` or `"nodenext"`, and reports `TS1479` | Use TypeScript 5.8 or later with `"module": "nodenext"`. `"node16"` keeps reporting the error in every version. Projects with `"module": "commonjs"` and `"moduleResolution": "node"` compile as before |
| Tests with Jest | See below. Vitest needs no change |
| Reads a file such as `dist/index.cjs` by its path | Import the package by its name |

### Jest

Jest loads ES modules only when Node.js runs with `--experimental-vm-modules`:

```json
{
  "scripts": {
    "test": "NODE_OPTIONS=--experimental-vm-modules jest"
  }
}
```

- On Node.js 24.9 or later with Jest 30.5, this is all you need. Tests can use `import` or `require()`, and `ts-jest` works too. Tests that load `@sodax/dapp-kit` or `@sodax/wallet-sdk-react` have to run as ES modules, as in v2.
- On Node.js 22, a `require()` of a SODAX package still fails inside Jest, including an `import` that Babel or `ts-jest` turns into one. Load the package with `await import('@sodax/sdk')`, or write the test as an ES module (`.mjs`). With `ts-jest`, run the tests as ES modules:

```json
{
  "extensionsToTreatAsEsm": [".ts"],
  "transform": {
    "^.+\\.ts$": ["ts-jest", { "useESM": true, "tsconfig": { "module": "esnext", "moduleResolution": "bundler" } }]
  }
}
```

## TON dependencies replaced

v3 no longer installs `@ton/core`, `@ton/crypto`, `@ton/ton` or `@tonconnect/sdk`. The TON code SODAX uses now ships inside `@sodax/sdk`, `@sodax/wallet-sdk-core` and `@sodax/wallet-sdk-react`. TON flows work as before, and `@sodax/wallet-sdk-react` still loads `@tonconnect/ui` for the wallet modal. No SODAX code reads a global `Buffer` any more, TON included; it imports it from the `buffer` package. Some third-party dependencies (for example `bitcoinjs-lib`) still read the global when they load, as in v2, so keep your `Buffer` polyfill. The changes below only affect code that passed `@ton/core` values to SODAX helpers.

### `@sodax/sdk`

- `tonWalletAddress` returns SODAX's bundled `Address`, and `buildTonCommentBody` and `buildJettonDepositBody` return its bundled `Cell`. They keep the methods SODAX uses (`Address.toString()`, `toRawString()`, `equals()`, `hash`, `workChain`; `Cell.toBoc()`, `hash()`, `beginParse()`), but they are not `@ton/core` classes. To hand one to `@ton/core`, go through its string or BoC: `Address.parse(addr.toString())`, `Cell.fromBoc(cell.toBoc())`.
- `tonAddressHash`, `parseTonComment` and `parseJettonNotificationMemo` take the bundled types. Pass `tonAddressHash` the address string instead of a `@ton/core` `Address`; the two parse helpers only take cells from SODAX's own helpers.
- A TonConnect wallet refusal is still rethrown as is from `TonSpokeService.deposit`. It is now recognised by the error's TonConnect `info` text instead of `instanceof` `@tonconnect/sdk`'s `UserRejectsError`.

### `@sodax/wallet-sdk-react`

- The TON code loads on the first TON balance read. If it cannot be loaded, for example because the network dropped, `getBalance` and `getBalances` reject. A failed RPC read still returns `0n`, as in v2. `useXBalances` turns the rejection into its error state; add a `catch` where you call the service yourself.

## TON deposits keep nothing on the instance

A `Sodax` instance no longer remembers TON deposits. `sodax.spoke.ton.resumeDeposit` and `waitForTransactionReceipt` answer the same on every instance, for example after a page reload or on another server. `TonDepositRecovery` keeps its shape, so details saved by v2 still resume. Two things change:

- **A deposit pays only the configured reserve.** `sodax.spoke.ton.deposit` throws before anything is signed, in raw mode too, when the relay names a reserve address other than `addresses.reserve` of TON's chain settings. v2 logged a warning and paid the address the relay named. If the reserve moves, TON deposits stop until the configuration names the new address: upgrade the SDK, or set `addresses.reserve` for TON yourself (see [CONFIGURE_SDK.md](https://github.com/gosodax/sodax-sdks/blob/main/packages/sdk/docs/CONFIGURE_SDK.md)). `waitForTransactionReceipt` reads the configured reserve: recovery details saved for a deposit that paid another reserve still resume and are notified, but a receipt wait does not find that transaction.
- **Alike deposits are not told apart.** Every reserve transaction that arrived after the deposit started and has its memo, sender, amount and token matches it. `deposit` and `resumeDeposit` notify the relay of every match, which is safe to repeat, and return the hash of the oldest. v2 handed each call on one instance a different hash, which another instance could not repeat. Two alike deposits made close together can therefore both resolve to the same hash, and both are notified. A resume cannot tell its own transfer from an alike later one: when the first never arrived and an alike second did, resuming the first resolves to the second's hash. v2 did the same on a new instance and reported the first as not found only on the instance that sent both. A transfer that lands after a call returned is notified by the next `resumeDeposit` with its memo. So resume a deposit that timed out instead of sending again, and when you did send again, resume the first one once more after the second returned. What a TON deposit sends is unchanged from v2.

## Solana dependencies replaced

v3 no longer installs `@solana/web3.js`, `@solana/spl-token`, `@solana/wallet-adapter-*` or `@coral-xyz/anchor`. The Solana code SODAX uses now ships inside `@sodax/sdk`, `@sodax/wallet-sdk-core` and `@sodax/wallet-sdk-react`. Transactions encode byte for byte as before, and swaps, balances, wallet connections and signing need no change.

**One line to add:** if your app, or a component library it uses, calls `useWallet()` or `useConnection()` from `@solana/wallet-adapter-react` inside `SodaxWalletProvider`, add this before the provider renders. Without it those hooks no longer see the wallet SODAX connected.

```ts
import '@sodax/wallet-sdk-react/solana-wallet-adapter';
```

| If your code | What to do |
| --- | --- |
| Imports `@solana/web3.js`, `@solana/spl-token`, `@solana/wallet-adapter-react` or `@coral-xyz/anchor` without listing it in your own `package.json` | Add the versions v2 installed: `@solana/web3.js@^1.98.0`, `@solana/spl-token@^0.4.9`, `@solana/wallet-adapter-react@^0.15.35`, `@coral-xyz/anchor@^0.30.1`. Name the version, because `npm install @solana/web3.js` now installs 3.x, a different library |
| Already lists one of these packages | Nothing. Keep your version: SODAX accepts any, and never uses your copy at runtime except for the added import line above |
| Checks SODAX values with `instanceof PublicKey`, `instanceof VersionedTransaction` or `instanceof Connection` | The check is now false. Test the shape instead, for example `'version' in tx` in a custom `signTransaction` |
| Uses SODAX's Solana types without installing `@solana/web3.js` | Keep `skipLibCheck: true`, the default in most project templates. SODAX declarations then fall back to bundled copies of the web3.js types |

### What stays the same

- `sodax.spoke.solana.connection` and `SolanaWalletProvider.connection` keep every web3.js `Connection` method, subscriptions included, and its types when you install `@solana/web3.js` 1.x. The calls SODAX makes are built in; the first other call loads a bundled copy of web3.js as a separate file.
- Public keys, instructions and transactions can be passed between SODAX and your own web3.js 1.x in both directions. As in v2, web3.js 3.x objects don't mix with them: go through strings and bytes, for example `new PublicKey(key.toBase58())`.
- `getProvider`, `getAssetManagerIdl`, `getConnectionIdl`, `getAssetManagerProgram` and `getConnectionProgram` still return Anchor objects. Anchor loads when you first call one.

### Behaviour changes

- SODAX no longer downloads the program IDL before each deposit or message, which saves one or two RPC requests per transaction.
- `confirmTransaction` with a blockhash strategy polls over HTTP until the blockhash expires instead of opening a WebSocket, so RPC endpoints without WebSocket support work. Calls that pass an `abortSignal` or only a signature still go to web3.js. A transaction that failed on-chain resolves with `value.err` set.
- `SolanaWalletProvider.sendTransactionWithConfirmation` always rejects when the transaction failed on-chain. In v2 it returned the signature or rejected, depending on how quickly the transaction landed.
- Solana wallets are discovered through the Wallet Standard only. The mobile adapter that Android browsers used to add was never offered as a SODAX connector.
- `WalletError` from the Solana wallet layer is one class. Its `name` is still the wallet-adapter name, such as `WalletNotConnectedError`, so compare `error.name` instead of using `instanceof`.
- The npm packages themselves are larger, because they carry the load-on-demand files. What an app installs in total, and what its users download on page load, are both smaller.

## Bitcoin without a trading wallet

In v2, Bitcoin went through Bound Exchange: users signed in and moved their BTC into a trading wallet first. In v3 they pay straight from their own address, and payouts go straight to it. There is nothing to sign in to, fund or renew. [SODAX for Bitcoin](https://docs.sodax.com/developers/how-to/bitcoin-integration) describes the new flow.

This is a different chain to SODAX, with its own chain key, relay id, token address and hub wallets, so nothing a user holds on the v2 chain appears in v3.

### Before you upgrade: let users take their funds out

**v3 cannot reach funds that are still in Bound.** While your app still runs v2, keep a screen where each Bitcoin user signs in and does the following, in this order:

1. Cancel open limit orders from or to `BITCOIN_MAINNET` (`useCancelLimitOrder`). They never expire, and only the user can cancel them.
2. Renew expired UTXOs, if there are any (`useRenewUtxos`).
3. Close money-market positions on `BITCOIN_MAINNET`: repay, then withdraw.
4. Withdraw the trading-wallet balance, BUSD included, to their own address (`useRadfiWithdraw`).

Upgrade when no user has anything left there, or keep the v2 screen running as a separate page.

### What changes for users

| | v2 | v3 |
| --- | --- | --- |
| Setup | Sign in, then fund a trading wallet | None |
| Pays from | `1…`, `3…`, `bc1q…`, `bc1p…` | `1…`, `bc1q…` (native SegWit), `bc1p…`. A `3…` or P2WSH address is refused before any BTC moves, but can receive |
| Tokens | BTC and BUSD | BTC |
| Time per deposit | Does not wait for Bitcoin | One confirmation, about 10 minutes and sometimes an hour |
| Smallest payout to Bitcoin | 546 sats | 2,546 sats, of which the relay keeps 2,000 as its fee |
| Cancel a swap from Bitcoin | Yes | No. SODAX cancels it when it expires, and refunds it |

### What to change in your code

Change the chain key, read the token again because its address is different, and pass the user's own address:

```ts
// v2
const chainKey = ChainKeys.BITCOIN_MAINNET;
const dstAddress = loadRadfiSession(address)?.tradingAddress;

// v3
const chainKey = ChainKeys.BITCOIN_MPC_MAINNET;
const dstAddress = address;
const btc = spokeChainConfig[chainKey].supportedTokens.BTC;
```

| If your code | What to do |
| --- | --- |
| Swaps from Bitcoin | Offer it only when `sodax.swaps.getSupportedSwapTokensByChainId(ChainKeys.BITCOIN_MPC_MAINNET)` returns BTC. Set a deadline 2 hours ahead and submit the swap instead of waiting in the browser: see [Swap BTC with the SDK](https://docs.sodax.com/bitcoin/swap-with-sdk) |
| Bridges, supplies or repays from Bitcoin | Save the transaction ID and resume with it after a failure: see [Resume if it fails](https://docs.sodax.com/developers/how-to/bitcoin-integration#resume-if-it-fails) |
| Stores `'bitcoin'` as a chain key, or relay chain id `627463` | Use `'bitcoin-mpc'` and `322` for new actions. v3 cannot look up the status of old ones |
| Passes `extras.bound` or `bound` in an API body | Remove it. Pass `srcPublicKey` when a raw deposit pays from a `bc1p…` address |
| Signs a raw Bitcoin transaction with `signAndSubmitRawTransaction` | Sign `tx.psbt` with `walletProvider.signTransaction(tx.psbt, true)`, read the result with `readSignedBitcoinTx`, and broadcast it yourself |
| Builds a raw withdraw or borrow from Bitcoin (`raw: true`) | Not available. Pass a wallet provider; the user signs a message |
| Sets `chains[ChainKeys.BITCOIN_MAINNET]` with `rpcUrl`, `radfi` or `walletMode`, or the top-level `radfi` option | Set only `rpcUrl`, on `BITCOIN_MPC_MAINNET`: an Esplora REST base. In `RpcConfig` it is now a plain string |
| Implements `IBitcoinWalletProvider` | See [Custom wallet providers](https://docs.sodax.com/developers/how-to/bitcoin-integration#custom-wallet-providers) for what each method must return |
| Converts Bitcoin addresses with `encodeAddress` | It now returns the address's key hash, not its text, and `reverseEncodeAddress` reads only a recipient script from `encodeRecipient` |

### `@sodax/types`

| Removed | Replacement |
| --- | --- |
| `ChainKeys.BITCOIN_MAINNET` (`'bitcoin'`) and its entries in every chain and token table, BUSD on Bitcoin included | `ChainKeys.BITCOIN_MPC_MAINNET` (`'bitcoin-mpc'`), with BTC only |
| `BitcoinRpcConfig` | `string` in `RpcConfig` |
| `RadfiConfig`, `RadfiOptions`, `RadfiSigner`, `RadfiSignContext`, `RadfiDepositTxResponse`, `BOUND_API_HOST`, `BOUND_COMPANION_HOSTS`, `DEPRECATED_BOUND_HOSTS` | None |
| `BitcoinBoundExtrasV2`, and `bound` in `SwapExtrasV2` and `CreateBridgeIntentParamsV2` | None |
| `BitcoinTransactionStatus`, `BitcoinTransactionInput`, `BitcoinTransactionOutput`, `BitcoinFee`, `UTXO` | None. `BitcoinRawTransactionReceipt` is now `{ txid, confirmed, block_height? }` |
| `isNativeBitcoinToken` | `isNativeToken` |

`BitcoinRawTransaction` gains `psbt` and `token`. The Bitcoin gas estimate is now `{ fee, feeRate }` instead of a `bigint`. `BitcoinChainKey`, `isBitcoinChainKey` and the chain type `'BITCOIN'` keep their names.

### `@sodax/sdk`

| Removed | Replacement |
| --- | --- |
| `RadfiProvider`, `RadfiApiError`, `WalletMode`, `sodax.spoke.bitcoin.radfi`, `.walletMode` and every trading-wallet method of `BitcoinSpokeService` | None |
| `getOnDemandRelayIdentity`, `OnDemandRelayData`, `BtcPayload`, `OnDemandBtcPayload`, `encodeBtcPayloadToBytes` | `context.trackingId` on a failed withdraw or borrow, passed to `sodax.spoke.settle` |
| `BitcoinSpokeService.signAndSubmitRawTransaction`, `.signAndBroadcastTransaction`, `normalizePsbtToBase64`, `normalizeSignatureToBase64` | `readSignedBitcoinTx` |
| `isNativeBitcoinTransfer`, `isValidBitcoinAddress`, `canonicalizeBitcoinAddress`, `estimateBitcoinTxSize`, `calcOpReturnOutputVbytes` | None |
| `BitcoinBoundExtras`, and `bound` in the swap and bridge `extras` | None |

### `@sodax/dapp-kit`

| Removed | Replacement |
| --- | --- |
| `useRadfiAuth`, `useEnsureRadfiAccessToken`, `useRadfiSession`, `loadRadfiSession`, `saveRadfiSession`, `clearRadfiSession` | None |
| `useTradingWallet`, `useTradingWalletBalance`, `useBitcoinTradingSetup`, `useFundTradingWallet`, `useRadfiWithdraw`, `useExpiredUtxos`, `useRenewUtxos` | `useBalances` for the spendable balance |

`useBitcoinBalance` is unchanged.

### `@sodax/wallet-sdk-react`

Connectors are the same. In the wallet config, key the `BITCOIN` slot by the new chain: `BITCOIN: { chains: { [ChainKeys.BITCOIN_MPC_MAINNET]: { rpcUrl } } }`.

## Bitcoin dependencies slimmed

This section is about packages only; how Bitcoin settles changes too, see [Bitcoin without a trading wallet](#bitcoin-without-a-trading-wallet). SODAX still uses the `bitcoinjs-lib` 6 your app shares with it, so you can pass a `Psbt` in either direction. SODAX now loads `bitcoinjs-lib` the first time it builds or signs a Bitcoin transaction, and `sats-connect` the first time a user picks Xverse or Hana, instead of when the page loads.

v3 no longer installs `ecpair`, `bip322-js`, `secp256k1` or `@bitcoinerlab/secp256k1`. If your code imports one of them without listing it in your own `package.json`, add the version v2 installed: `ecpair@^2.0.1`, `bip322-js@^3.0.0`, `secp256k1@^5.0.1`, `@bitcoinerlab/secp256k1@^1.2.0`. Key pairs from `ecpair` 2 still work with `BitcoinWalletProvider.getPayment`.

One case needs a line of code. In v2, importing any SODAX package that includes Bitcoin called `initEccLib` on the `bitcoinjs-lib` your app shares with it. In v3 that happens only when your bundle includes `Sodax`, `BitcoinSpokeService` or `BitcoinWalletProvider`. If your app uses none of them (for example only `EvmWalletProvider`, or only `SodaxWalletProvider`) and builds Taproot addresses or transactions with `bitcoinjs-lib` itself, call `initEccLib` in your own code.

One fix comes with it: `BitcoinWalletProvider.signBip322Message` with a private key works again for SegWit, nested SegWit and Taproot addresses. In v2 it failed with `Need a Utxo input item for input #0` on installs that resolved `bitcoinjs-lib` 6.1.10.

## XRP Ledger dependencies replaced

XRP Ledger code needs no change. v3 no longer installs `xrpl` or `ripple-keypairs`: the part SODAX uses now ships inside `@sodax/wallet-sdk-core`. `XrpWalletProvider` with a private key gives the same address and public key, and signs messages and transactions to the same bytes as in v2. GemWallet is not affected.

| If your code | What to do |
| --- | --- |
| Imports `xrpl` or `ripple-keypairs` without listing it in your own `package.json` | Add the version v2 installed: `xrpl@^4.2.0`, `ripple-keypairs@^2.0.0` |
| Signs a transaction type other than `Payment` and `TrustSet` through a private-key `XrpWalletProvider`, which its types never allowed | Sign it with `Wallet` from `xrpl`. SODAX now refuses it |

One side effect goes away. In v2 installs with `ripple-binary-codec` older than 2.8, loading SODAX could also set `bignumber.js` to print numbers without an exponent, in your own code and in the money market USD strings. v3 leaves that setting alone, as newer v2 installs already do, so `new BigNumber('1e21').toString()` is `'1e+21'`. Use `toFixed()` where you need plain digits, for example before `BigInt()`.

## Wallet providers bundle one chain at a time

Imports from `@sodax/wallet-sdk-core` do not change. An app that imports one wallet provider now bundles the code of that chain only; in v2 most of the other chains came along.

One side effect goes with it. In v2, importing any wallet provider also gave `bitcoinjs-lib` the curve library it needs for Taproot. v3 does so when your app uses `BitcoinWalletProvider` or `Sodax` from `@sodax/sdk`. If your own code builds Taproot payments with `bitcoinjs-lib` and your app uses neither, call `initEccLib` from `bitcoinjs-lib` yourself.

## Token and chain tables ship once

Imports do not change. An app that uses only chain keys, chain checks, one wallet provider or an HTTP API client no longer bundles the token tables, and an app that uses several SODAX packages bundles them once instead of once per package.

To make that possible, the files of `@sodax/sdk`, `@sodax/wallet-sdk-core`, `@sodax/swaps-api` and `@sodax/bridge-api` import `@sodax/types` instead of carrying a copy. Your package manager already installs it with them. Only a setup that copies a single SODAX file out of `node_modules` needs to bring `@sodax/types` along.

## ICON support removed

The ICON blockchain has been retired, so v3 drops it from every package.

### `@sodax/types`

| Removed | Replacement |
| --- | --- |
| `'ICON'` in `ChainType` / `ChainTypeArr` | None |
| `ChainKeys.ICON_MAINNET` (`'0x1.icon'`), `IconChainKey`, `ICON_CHAIN_KEYS`, `ICON_CHAIN_KEYS_SET`, `isIconChainKey` | None |
| `spokeChainConfig['0x1.icon']`, `IconSpokeChainConfig`, `iconSupportedTokens` (ICX, wICX, BALN, ICON bnUSD) | None |
| `IconAddress`, `IconEoaAddress`, `IconContractAddress`, `IcxTokenType` | None |
| `IconRawTransaction`, `IconReturnType`, `IcxRawTransaction`, `IcxCallTransaction`, `IconTransactionResult`, `IconGasEstimate` | None |
| `IIconWalletProvider` (and its member in `IWalletProvider`) | None |
| `ICON_TX_RESULT_WAIT_MAX_RETRY` | None |
| `hubConfig.addresses.icxMigration`, `hubConfig.addresses.balnSwap` | None |
| ICON entries in `swapSupportedTokens`, `moneyMarketSupportedTokens` and the other per-chain token lists | None |

`bnUSDLegacySpokeChainIds` and `bnUSDLegacyTokens` now cover Sui and Stellar only, and `newbnUSDSpokeChainIds` is every supported chain key. The hub token `IbnUSD` stays: it is still the vault for Sui and Stellar legacy bnUSD.

The ICON chain logo and the ICX, wICX and BALN token logos are removed from `@sodax/assets`.

### `@sodax/sdk`

| Removed | Replacement |
| --- | --- |
| `IconSpokeService`, `sodax.spoke.icon` | None |
| `isIconAddress`, `isIconChainKeyType`, `isResponseAddressType`, `isResponseSigningType`, `isJsonRpcPayloadResponse` and the Hana ICON wallet types they guarded | None |
| `MigrationService.migrateIcxToSoda`, `createMigrateIcxToSodaIntent` | None |
| `MigrationService.revertMigrateSodaToIcx`, `createRevertSodaToIcxMigrationIntent` | None |
| `MigrationService.migrateBaln`, `createMigrateBalnIntent` | None |
| `MigrationService.icxMigration`, `MigrationService.balnSwapService`, `IcxMigrationService`, `BalnSwapService`, `LockupPeriod` | None |
| `IcxMigrateParams`, `IcxCreateRevertMigrationParams`, `IcxMigrateAction`, `IcxRevertMigrationAction`, `BalnMigrateParams`, `BalnMigrateAction` | None |
| `isIcxMigrateParams`, `isBalnMigrateParams`, `isIcxCreateRevertMigrationParams` | None |
| `RevertMigrationOrchestrationError`, `RevertMigrationOrchestrationErrorCode`, `isRevertMigrationOrchestrationError` | None |
| `MigrationLookupError`, `MigrationLookupErrorCode`, `isMigrationLookupError`, and `LOOKUP_FAILED` in `MigrationErrorCode` | None |
| `icxSwap` and `balnSwap` ABIs | None |

Other changes:

- `SupportedMigrationTokens` is now `['bnUSD']`, and `MigrationOp` is now `'migratebnUSD'`.
- `MigrationParams<K>` and `MigrationRevertParams<K>` are now both `UnifiedBnUSDMigrateParams<K>`, and `MigrationService.approve` takes `UnifiedBnUSDMigrateAction<K, Raw>`.
- `MigrationService.isAllowanceValid(params, 'migrate')` no longer requires an EVM or ICON `dstAddress`. Like `'revert'`, it only requires a non-empty one; `createMigratebnUSDIntent` still validates the address for the destination chain.
- `MigrationService.approve(params, 'revert')` now accepts a Sonic (hub) source and approves the user router as spender, matching `isAllowanceValid`. In v2 it failed with `VALIDATION_FAILED` for a Sonic → Sui/Stellar bnUSD revert.
- Wallet rejections with the ICON Hana codes (`CANCEL_SIGNING`, `CANCEL_JSON-RPC`, `-31002`) are no longer classified as `USER_REJECTED`.
- `encodeAddress` and `reverseEncodeAddress` no longer accept ICON addresses.
- The `icon-sdk-js` dependency is gone.

### `@sodax/swaps-api` and `@sodax/bridge-api`

A raw transaction for an ICON chain key is no longer parsed with an ICON schema; an unknown key falls back to the permissive schema.

### `@sodax/wallet-sdk-core`

`IconWalletProvider` and its config and defaults types (`IconWalletDefaults` and the ICON wallet configs) are removed, along with the `icon-sdk-js` dependency.

### `@sodax/wallet-sdk-react`

| Removed | Replacement |
| --- | --- |
| The `@sodax/wallet-sdk-react/xchains/icon` subpath (`IconXService`, `IconHanaXConnector`, `CHAIN_INFO`, `SupportedChainId`) | None |
| `ICON` in `SodaxWalletConfig`, `IconChainEntry`, `IconTypeConfig` | Remove `ICON: {…}` from your wallet config |
| The ICON reconnect on start-up | None |

Hana stays supported on the other chains it covers, such as EVM, Bitcoin (`BitcoinHanaXConnector`, id `hana-bitcoin`) and Stacks. `['hana']` in `useBatchConnect` and `useBatchDisconnect` no longer reaches ICON.

### `@sodax/dapp-kit`

| Removed | Replacement |
| --- | --- |
| `useMigrateIcxToSoda`, `UseMigrateIcxToSodaVars` | None |
| `useRevertMigrateSodaToIcx`, `UseRevertMigrateSodaToIcxVars` | None |
| `useMigrateBaln`, `UseMigrateBalnVars` | None |

`useMigrationApprove` and `useMigrationAllowance` now take bnUSD migration params only (`UnifiedBnUSDMigrateAction` / `UnifiedBnUSDMigrateParams`). `useMigratebnUSD` is unchanged.

## Injective dependencies replaced

v3 no longer installs any `@injectivelabs/*` package or `cosmjs-types`. The Injective code SODAX uses now ships inside `@sodax/sdk`, `@sodax/wallet-sdk-core` and `@sodax/wallet-sdk-react`. Injective flows work as before; the changes below only affect code that touched Injective types directly.

### `@sodax/types`

- `InjectiveTxLog.msg_index` is now `msgIndex`, the field name the receipt actually carries at runtime.

### `@sodax/wallet-sdk-core`

- `Network` (re-exported as a type) now covers `'mainnet'`, `'mainnetSentry'`, `'testnet'` and `'testnetSentry'` only. `ChainId` and `EvmChainId` are literal union types, so pass a value such as `'mainnet'` or `'injective-1'`. Code that uses a runtime value such as `Network.Mainnet` keeps working only if it imports it from `@injectivelabs/*` itself.
- `MsgBroadcaster` is now a structural interface: any broadcaster with `endpoints`, `walletStrategy.getAddresses()`, `walletStrategy.getPubKey()` and `broadcastWithFeeDelegation()` is accepted, such as `InjectiveXService.getInstance().msgBroadcaster` from `@sodax/wallet-sdk-react/xchains/injective`. Injective's own `@injectivelabs/wallet-core` `MsgBroadcaster` no longer type-checks: its `broadcastWithFeeDelegation()` expects upstream message classes.

### `@sodax/wallet-sdk-react`

- `InjectiveXService.walletStrategy`, `msgBroadcaster`, `chainGrpcWasmApi` and `indexerGrpcAccountPortfolioApi` are now SODAX's trimmed copies. The wallet strategy supports MetaMask, Keplr and Leap, the three wallets the Injective connectors offer; hardware, WalletConnect and other Injective wallets are gone.
- The optional `libsodium-wrappers-sumo` peer dependency is no longer needed.

### `@sodax/libs`

- The `@sodax/libs/injective/wallet-strategy` subpath is removed. Use the wallet strategy from `InjectiveXService.getInstance().walletStrategy` (`@sodax/wallet-sdk-react/xchains/injective`), or install `@injectivelabs/wallet-strategy` yourself if you need its full wallet list.
- The optional `libsodium-wrappers-sumo` peer dependency is dropped.

## Stellar dependencies replaced

`@sodax/sdk`, `@sodax/wallet-sdk-core` and `@sodax/wallet-sdk-react` no longer depend on `@stellar/stellar-sdk` or `@creit.tech/stellar-wallets-kit`. Each one bundles only the parts of Stellar SDK 17.5 and Stellar Wallets Kit 2.8 that it uses, so they stop arriving in your `node_modules` through SODAX. Transactions SODAX builds encode byte for byte as before.

| Changed | What to do |
| --- | --- |
| Your code imported `@stellar/stellar-sdk` or `@creit.tech/stellar-wallets-kit` without listing it in your own `package.json` | Add it to your own dependencies, or import `Networks` from `@sodax/wallet-sdk-core` |
| The Freighter wallet is listed with the name "Varial", the extension's new name | Nothing: its connector id stays `freighter`, so saved connections still reconnect |

### Type-level breaks

Stellar types in SODAX declarations are now the bundled copies, not `@stellar/stellar-sdk` 15 types. Values from your own `@stellar/stellar-sdk`, version 17 included, do not type-check against them: pass values SODAX returned, or cross the boundary as XDR strings.

| v2 | v3 |
| --- | --- |
| `StellarSpokeService.buildDepositCall` and `buildSendMessageCall` return `xdr.Operation<Operation.InvokeHostFunction>` | They return `xdr.Operation`; pass it to `buildPriorityStellarTransaction` unchanged |
| `StellarSpokeService.buildPriorityStellarTransaction(…, operation: xdr.Operation<Operation.InvokeHostFunction>)` | Takes `xdr.Operation`, the value the two build methods return |
| `CustomSorobanServer.simulateTransaction(tx: Transaction<Memo<MemoType>, Operation[]>)`; `StellarSpokeService.signAndSendTransaction` and `submitOrRestoreAndRetry` take `@stellar/stellar-sdk` transactions | They take the bundled `Transaction` (and `FeeBumpTransaction`), as SODAX builds them |
| `CustomSorobanServer` inherits every `rpc.Server` method | It has `getAccount`, `getAccountEntry`, `getLedgerEntry`, `getLedgerEntries`, `getNetwork`, `getTransaction`, `simulateTransaction` and `sendTransaction`; for the others, use `rpc.Server` from your own `@stellar/stellar-sdk` with the same RPC URL |
| XDR values expose fields as methods: `op.body().invokeHostFunctionOp().hostFunction()`, `signature.signature()` | Fields are properties: check `op.body.type === 'invokeHostFunction'`, then read `op.body.invokeHostFunctionOp.hostFunction`; `signature.signature` is a `Signature` whose bytes are `signature.signature.value` |
| XDR serialization: `op.toXDR('base64')` | `op.toXdr('base64')` |
| `Keypair.sign`, `Keypair.rawPublicKey` and `Transaction.hash()` return `Buffer` | They return `Uint8Array`; wrap with `Buffer.from(x)` where you need `Buffer` methods such as `.toString('hex')` |

## PancakeSwap dependencies replaced

v3 no longer installs `@pancakeswap/infinity-sdk`, `@pancakeswap/v3-sdk` or `@pancakeswap/swap-sdk-core`. The concentrated-liquidity helpers SODAX uses now ship inside `@sodax/sdk`. An app bundles them only when it uses `ClService` or the `Sodax` class. Pool and position reads, liquidity math and the supply, increase, decrease and claim calldata are unchanged; the changes below only affect code that touched the PancakeSwap classes directly.

### `@sodax/sdk`

- `PoolData.price`, `PoolData.token0` / `token1` (and the underlying tokens), `ClPositionInfo.tickLowerPrice` / `tickUpperPrice` and `EnrichedToken.token` are now SODAX's own `Price` and `Token` classes. `toSignificant`, `toFixed`, `invert`, `multiply`, `numerator`, `denominator`, `baseCurrency`, `quoteCurrency`, `scalar`, and the token fields, `equals`, `sortsBefore` and `serialize` behave as before, with the same output.
- `Price.quote`, `Price.fromDecimal`, the `Price({ baseAmount, quoteAmount })` constructor and `Token`'s `BaseCurrency` base class are gone. Read prices from the values `ClService` returns, or convert with `ClService.priceToTick` and the other `ClService` helpers.
- These classes are not assignable to the `@pancakeswap/swap-sdk-core` types. Code that annotated SDK values with them should use the SDK's own types instead, for example `PoolData['price']` or `PoolData['token0']`.

## `rlp` dependency removed

`@sodax/sdk` no longer installs the `rlp` package. `SpokeService.encodeTransfer` and the address helpers (`encodeAddress`, `reverseEncodeAddress`, `encodeTokenIdentifier`, `encodeRecipient`) return the same bytes as before for valid input, now built with viem. If your own code imported `rlp` without listing it in your `package.json`, add it there, or use `toRlp` and `fromRlp` from viem.

Two edges changed:

- `SpokeService.encodeTransfer` throws on a token, address or data value that is not `0x`-prefixed hex. v2 encoded such a string as text.
- `reverseEncodeAddress` for Bitcoin, NEAR and Injective uses the standard `TextDecoder`, which browsers, Node, Deno and Bun provide. A runtime without it needs a polyfill.

## Address helpers without chain libraries

Imports do not change. `encodeAddress`, `reverseEncodeAddress`, `encodeTokenIdentifier` and `encodeRecipient` no longer load a chain's library to write its bytes, and neither do the checks that a recipient can receive a payout on the XRP Ledger, Hedera, Stellar and NEAR. They return the same bytes and text and send the same requests as before, held against results recorded from the libraries.

One edge changed:

- `reverseEncodeAddress` for Stacks throws on bytes that are not a Stacks address. v2 printed whatever Clarity value the bytes held, so an integer came back as its digits.

## One folder per feature, built from entries

Inside `@sodax/sdk`, each feature now sits in its own folder beside the chain folders, and the code every app loads builds an instance from the chain and feature entries it is handed. The next section says how an app hands them over. Feature methods answer as before, held against answers recorded for every chain.

Two edges changed:

- A `SpokeService` you construct yourself with `new SpokeService({ config, hubProvider })` serves the hub chain only. Reading a chain service on it, such as `spoke.stellar`, throws, and a call for a spoke chain fails, each with an error that names the chain type it was not given. Its type is still `SpokeService`, a spoke for every chain, so the compiler does not refuse such a call. Use `sodax.spoke`, which serves the chain types the instance lists and is typed for them.
- `sodax.moneyMarket.isAllowanceValid` with a recipient on Stellar (`dstChainKey` and `dstAddress`) gives the same answer from the same Horizon request. When that request fails, the `cause` of the `ALLOWANCE_CHECK_FAILED` error is a plain `Error`, such as `Stellar account … does not exist`, instead of the Stellar library's error class.

## `new Sodax` takes `chains` and `features`

An instance is made of the chain types and features it is handed, and an app's bundle holds those and no others. `chains` and `features` are required. Apply the steps below in order. Each one is a rewrite of what the compiler, or the error thrown when the instance is created, points at.

### Step 1: hand `new Sodax` the two options

To keep everything, as in v2, take both records from `@sodax/sdk/all`. To ship only what the app uses, import each entry from its path.

```ts
// v2
import { Sodax } from '@sodax/sdk';
const sodax = new Sodax();

// v3, everything
import { Sodax } from '@sodax/sdk';
import { chains, features } from '@sodax/sdk/all';
const sodax = new Sodax({ chains, features });

// v3, only what the app uses
import { Sodax } from '@sodax/sdk';
import { evm } from '@sodax/sdk/chains/evm';
import { swaps } from '@sodax/sdk/features/swaps';
const sodax = new Sodax({ chains: { evm }, features: { swaps } });
```

List the chain types where your users sign, send or read. `evm` covers every EVM chain, and the hub is part of every instance. A swap, bridge or withdrawal can still pay out on any chain SODAX supports, listed or not. `new Sodax()` without the two options throws and says what to write. A key set to `undefined` lists nothing, so an app can list an entry on a condition: `solana: enabled ? solana : undefined`.

The options that belong to no entry do not change: `api`, `solver`, `relay`, `logger`, `analytics`, `fee` and `apiKey` stay beside `chains` and `features`.

### Step 2: move each chain's settings onto the entry of its type

`entry.with(settings)` takes the value the v2 key took. The entry is named after the chain's type in lower case, so the settings of `ChainKeys.ARBITRUM_MAINNET`, whose `getChainType` is `'EVM'`, go on `evm`.

```ts
// v2
new Sodax({
  chains: {
    [ChainKeys.ARBITRUM_MAINNET]: { rpcUrl: 'https://arbitrum.example.com' },
    [ChainKeys.SOLANA_MAINNET]: { rpcUrl: 'https://solana.example.com' },
  },
});

// v3
import { evm } from '@sodax/sdk/chains/evm';
import { solana } from '@sodax/sdk/chains/solana';

new Sodax({
  chains: {
    evm: evm.with({ [ChainKeys.ARBITRUM_MAINNET]: { rpcUrl: 'https://arbitrum.example.com' } }),
    solana: solana.with({ [ChainKeys.SOLANA_MAINNET]: { rpcUrl: 'https://solana.example.com' } }),
  },
  features,
});
```

To change one entry of the full record, spread it: `{ ...chains, solana: chains.solana.with({ ... }) }`.

### Step 3: move Sonic's settings to `hub`

v2 had two places for Sonic: `hub` and `chains[ChainKeys.SONIC_MAINNET]`. v3 has `hub`. One key, such as `rpcUrl`, now sets Sonic for the hub and for calls that start on Sonic.

```ts
// v2
new Sodax({
  hub: { rpcUrl: 'https://sonic.example.com' },
  chains: { [ChainKeys.SONIC_MAINNET]: { rpcUrl: 'https://sonic.example.com' } },
});

// v3
new Sodax({ chains, features, hub: { rpcUrl: 'https://sonic.example.com' } });
```

### Step 4: move each feature's settings onto its entry

This covers the v2 options `swaps`, `moneyMarket`, `bridge`, `leverageYield` and `dex`, and the deprecated `swapsOptions` and `bridgeOptions`, whose flag joins the other settings of its feature.

```ts
// v2
new Sodax({
  swaps: { partnerFee },
  swapsOptions: { useBackendSubmitTx: false },
  moneyMarket: { partnerFee },
});

// v3
import { moneyMarket } from '@sodax/sdk/features/moneyMarket';
import { swaps } from '@sodax/sdk/features/swaps';

new Sodax({
  chains,
  features: {
    swaps: swaps.with({ partnerFee, useBackendSubmitTx: false }),
    moneyMarket: moneyMarket.with({ partnerFee }),
  },
});
```

`.with()` called again on an entry merges the new settings over the ones it has, key by key. A `partnerFee` is one value: a later one replaces the earlier whole.

A v2 option that moved is refused when the instance is created, with the line to write instead.

| v2 option | v3 |
| --- | --- |
| `chains: { [chainKey]: settings }` | `chains: { solana: solana.with({ [chainKey]: settings }) }`, on the entry of the chain's type |
| `chains: { [ChainKeys.SONIC_MAINNET]: settings }` and `hub: settings` | `hub: settings` |
| `swaps`, `moneyMarket`, `bridge`, `leverageYield`, `dex` | `features: { swaps: swaps.with(settings) }`, on the feature's entry |
| `swapsOptions`, `bridgeOptions` | `features: { swaps: swaps.with({ useBackendSubmitTx }) }` |
| `api`, `solver`, `relay`, `logger`, `analytics`, `fee`, `apiKey` | Unchanged |

### Step 5: import each run-time name from its path

Every run-time name of a chain type or a feature is imported from its path, `@sodax/sdk/chains/<chain type>` or `@sodax/sdk/features/<feature>`. `@sodax/sdk` keeps core and every type, so an import that only names a type does not change. The compiler points at each import to move: `'SwapService' cannot be used as a value because it was exported using 'export type'`. [Moved names](#moved-names) lists every name with its path.

```ts
// v2
import { SwapService, type CreateIntentParams } from '@sodax/sdk';

// v3
import type { CreateIntentParams } from '@sodax/sdk';
import { SwapService } from '@sodax/sdk/features/swaps';
```

### Step 6: `@sodax/dapp-kit`

`SodaxProvider` takes the same options in `config`, which is now required. Keep the object outside the component, or memoize it, as before.

```tsx
// v2
const sodaxConfig: SodaxOptions = {
  chains: { [ChainKeys.BSC_MAINNET]: { rpcUrl: 'https://bsc.example.com' } },
};
<SodaxProvider config={sodaxConfig}>{children}</SodaxProvider>;

// v3
import { evm } from '@sodax/sdk/chains/evm';
import { swaps } from '@sodax/sdk/features/swaps';

const sodaxConfig = {
  chains: { evm: evm.with({ [ChainKeys.BSC_MAINNET]: { rpcUrl: 'https://bsc.example.com' } }) },
  features: { swaps },
};
<SodaxProvider config={sodaxConfig}>{children}</SodaxProvider>;
```

- `@sodax/sdk` is now a peer dependency of `@sodax/dapp-kit`, so an app holds one copy of it. The entries and the moved names come from `@sodax/sdk`: add it to your own `package.json` at the same version as `@sodax/dapp-kit`.
- A hook of a feature that is not listed renders, and holds the error below in its `error` once its query or mutation runs.
- The destination gates `useXrpGate`, `useHederaGate`, `useStellarGate` and `useNearStorageGate` read the chain service of the destination, so list `xrp`, `evm`, `stellar` or `near` for the destinations your app gates. Without it the gate sets `checkFailed` with the same error for every token on that chain, the native one included, and the first three block the action.

### Step 7: name the types of an instance that lists less

`Sodax` and `SodaxOptions` written with no type arguments are the instance, and the options, that list everything. For less, name your two records and pass their types.

```ts
// v2
const options: SodaxOptions = { hub: { rpcUrl: 'https://sonic.example.com' } };
function quote(sodax: Sodax) {}

// v3
const chains = { evm };
const features = { swaps };

const options: SodaxOptions<typeof chains, typeof features> = {
  chains,
  features,
  hub: { rpcUrl: 'https://sonic.example.com' },
};
function quote(sodax: Sodax<typeof chains, typeof features>) {}
```

- An instance type is exact. `Sodax<typeof chains, typeof features>` takes an instance made from those two records, and refuses one that lists more chain types, such as `Sodax` with no arguments. Code shared between apps takes the feature service typed for the chains it calls, such as `SwapService<ListedChainKey<typeof sodax>>`: it accepts the service of an instance that lists at least those chains. `SwapService` with no argument, as v2 code wrote it, is the service of an instance that lists everything.
- `SodaxOptions` is defined by `@sodax/sdk` and re-exported by `@sodax/dapp-kit`. `@sodax/types` no longer exports it, nor `SwapsClientOptions` and `BridgeClientOptions`.
- Chain settings are typed for their chain. A key that belongs to another chain, or a plain `string` where the chain wants an `http://` or `https://` URL, compiled in v2 and is an error now.

### What is not listed

- Reading a feature or chain service that is not listed, such as `sodax.moneyMarket` or `sodax.spoke.solana`, is a compile error, and at run time it throws with the import line to add. So the spoke of an instance that leaves a chain type out is not the class `SpokeService`: code that takes it types it `typeof sodax.spoke`. An `instanceof SpokeService` check on it widens it to a spoke for every chain, as `instanceof` does for any generic class, so the compiler stops refusing a chain that is not listed and the call is refused at run time.
- A parameter that names the chain a call acts on accepts the chains of the listed chain types and the hub, so starting a swap on a Solana chain is a compile error on an instance that lists `evm`. A parameter that names where a call delivers accepts every chain. An instance made from `@sodax/sdk/all`, and `Sodax` written as a type with no arguments, accept every chain key, so v2 code compiles unchanged against them, with the one exception under [A leverage yield payload carries its chain](#a-leverage-yield-payload-carries-its-chain).
- A chain key typed `SpokeChainKey`, from a route or a selector, is narrowed with `isListedChainKey(sodax, chainKey)` before a call acts on it. `ListedChainKey<typeof sodax>` is the type of the chain keys an instance acts on: params typed for any chain key, such as `SwapActionParams<SpokeChainKey>`, are refused, so type what the app holds by it, as in `SwapActionParams<ListedChainKey<typeof sodax>>`. See [The chains a call acts on](https://github.com/gosodax/sodax-sdks/blob/main/packages/sdk/docs/CONFIGURE_SDK.md#the-chains-a-call-acts-on).
- A call from JavaScript, or with a chain key the compiler cannot see through, that would act on a chain whose chain type is not listed is refused before any request. A feature method returns `VALIDATION_FAILED`, on its own or as the `cause` of the method's own error code, with `context.reason` set to `chain-not-listed` and `context.nextAction` giving the fix. A `sodax.spoke` method fails with an `Error` that names the chain type to add.
- `getDetailedStatus` on swaps, bridge and leverage yield takes a source on an MPC-relay chain only when that chain type is listed, because the record is read through the chain type. On an instance that does not list it the call is a compile error. From JavaScript it returns `LOOKUP_FAILED` when the read reaches that record, which on swaps and leverage yield is after the backend was asked. A source on any other chain is accepted as before.
- `sponsoring` needs `stellar` beside it.

### A leverage yield payload carries its chain

`sodax.leverageYield.deposit` and `withdraw` return a payload typed for the chain key they were given, where v2 typed it for every chain key. A call that takes the payload, or its `params`, then asks for the wallet provider of that chain, as every other feature does. `sodax.leverageYield.vaultSwap` and `vaultSwapWithApproval` are two such calls, and `sodax.swaps.isAllowanceValid` with the payload's `params` is another. One call shape stops compiling, on every instance: the chain key is typed narrower than `SpokeChainKey`, as a literal or as the keys of one chain family such as `EvmChainKey`, and the wallet provider is typed for every chain.

```typescript
const built = await sodax.leverageYield.deposit({ srcChainKey: ChainKeys.BASE_MAINNET, ...rest });
if (built.ok) await sodax.leverageYield.vaultSwap({ ...built.value, walletProvider });
// v2: `walletProvider` could be typed for any chain.
// v3: type it for the chain, as `IEvmWalletProvider` or `GetWalletProviderType<typeof ChainKeys.BASE_MAINNET>`.
```

Code that holds the chain key as `SpokeChainKey` gets the v2 payload and compiles unchanged.

### Moved names

The 209 run-time names that moved, by the path to import them from. The build writes this table and the list below it, and fails when they differ from what it exports.

| Import from | Names |
| --- | --- |
| `@sodax/sdk/chains/bitcoin` | `BitcoinSpokeService` |
| `@sodax/sdk/chains/cardano` | `CARDANO_MIN_RELEASE_LOVELACE`, `CardanoSpokeService`, `cardanoDepositMetadata`, `cardanoSignDataFields`, `cardanoSignDataPayload` |
| `@sodax/sdk/chains/evm` | `EvmSpokeService`, `HederaSpokeService`, `MonadSpokeService`, `connectionAbi`, `erc20Abi`, `spokeAssetManagerAbi` |
| `@sodax/sdk/chains/injective` | `Injective20Token`, `InjectiveSpokeService` |
| `@sodax/sdk/chains/near` | `NEAR_DEFAULT_GAS`, `NEAR_STORAGE_DEPOSIT`, `NearSpokeService` |
| `@sodax/sdk/chains/solana` | `SolanaSpokeService`, `convertTransactionInstructionToRaw`, `getAssetManagerIdl`, `getAssetManagerProgram`, `getConnectionIdl`, `getConnectionProgram`, `getProvider`, `getSolanaAddressBytes`, `hexToSolanaAddress`, `isSolanaNativeToken` |
| `@sodax/sdk/chains/stacks` | `StacksSpokeService`, `serializeAddressData`, `waitForStacksTransaction` |
| `@sodax/sdk/chains/stellar` | `CustomSorobanServer`, `CustomStellarAccount`, `StellarSpokeService` |
| `@sodax/sdk/chains/sui` | `SuiGrpcTransport`, `SuiSpokeService` |
| `@sodax/sdk/chains/ton` | `JETTON_TRANSFER_NOTIFICATION_OP`, `JETTON_TRANSFER_OP`, `TonDepositNotFoundError`, `TonSpokeService`, `buildJettonDepositBody`, `buildTonCommentBody`, `normalizeTonAddress`, `parseJettonNotificationMemo`, `parseTonComment`, `tonAddressHash`, `tonSignDataMessage`, `tonWalletAddress`, `tonWithdrawSignText` |
| `@sodax/sdk/chains/tron` | `TronSpokeService`, `assembleBroadcastHex`, `assertDepositTransfer`, `encodeTrc20TransferParams`, `readTrc20TransferCall`, `setExpiration`, `spliceMemo`, `tronAddressToWord` |
| `@sodax/sdk/chains/xrp` | `XrpSpokeService` |
| `@sodax/sdk/chains/zcash` | `ZCASH_DUST_ZATOSHIS`, `ZcashSpokeService`, `inspectZcashV5Deposit`, `parseZcashV5Outputs`, `zcashHash160`, `zcashP2pkhScript`, `zcashZip317Fee` |
| `@sodax/sdk/features/bridge` | `BridgeService`, `bridgeInvariant`, `isBridgeAllowanceCheckError`, `isBridgeApproveError`, `isBridgeCreateIntentError`, `isBridgeError`, `isBridgeLookupError`, `isBridgeOrchestrationError`, `isBridgeWithApprovalError` |
| `@sodax/sdk/features/dex` | `AssetService`, `ClService`, `DexService`, `Permit2Service`, `dexInvariant`, `isDexApproveError`, `isDexCreateIntentError`, `isDexError`, `permit2Abi`, `stataTokenFactoryAbi` |
| `@sodax/sdk/features/leverageYield` | `LeverageYieldService`, `MAX_POSITION_FEE_BPS`, `isLeverageYieldAllowanceCheckError`, `isLeverageYieldApproveError`, `isLeverageYieldCreateIntentError`, `isLeverageYieldError`, `isLeverageYieldLookupError`, `isLeverageYieldPostExecutionError`, `isLeverageYieldSwapError`, `isNoRouteRefusal`, `isVaultSwapWithApprovalError`, `leverageYieldInvariant`, `leveragedNetApyPct`, `projectLeverageLeg`, `reportPositionIntent`, `resolvePositionFundingAddress`, `sizeLeverageBorrow`, `timeToBreakevenYears` |
| `@sodax/sdk/features/migration` | `BnUSDMigrationService`, `MigrationService`, `SupportedMigrationTokens`, `isMigrateOrchestrationError`, `isMigrationAllowanceCheckError`, `isMigrationApproveError`, `isMigrationCreateIntentError`, `isMigrationError`, `isUnifiedBnUSDMigrateParams`, `migrationInvariant` |
| `@sodax/sdk/features/moneyMarket` | `BigNumberZeroDecimal`, `HALF_RAY`, `HALF_WAD`, `LTV_PRECISION`, `LendingPoolService`, `MoneyMarketDataService`, `MoneyMarketService`, `RAY`, `RAY_DECIMALS`, `SECONDS_PER_YEAR`, `USD_DECIMALS`, `UiPoolDataProviderService`, `WAD`, `WAD_RAY_RATIO`, `WEI_DECIMALS`, `binomialApproximatedRayPow`, `calculateAllReserveIncentives`, `calculateAllUserIncentives`, `calculateAvailableBorrowsMarketReferenceCurrency`, `calculateCompoundedInterest`, `calculateCompoundedRate`, `calculateHealthFactorFromBalances`, `calculateHealthFactorFromBalancesBigUnits`, `calculateLinearInterest`, `formatBasisPoints`, `formatEModeCategory`, `formatEModes`, `formatPercentage`, `formatReserve`, `formatReserveUSD`, `formatReserves`, `formatReservesAndIncentives`, `formatUserSummary`, `formatUserSummaryAndIncentives`, `getAndFormatReserveEModes`, `getCompoundedBalance`, `getLinearBalance`, `getMarketReferenceCurrencyAndUsdBalance`, `getReserveNormalizedIncome`, `getReservesEModes`, `isMoneyMarketAllowanceCheckError`, `isMoneyMarketApproveError`, `isMoneyMarketCreateIntentError`, `isMoneyMarketError`, `isMoneyMarketGasEstimationError`, `isMoneyMarketOrchestrationError`, `mmInvariant`, `nativeToUSD`, `normalize`, `normalizeBN`, `normalizedToUsd`, `rayDiv`, `rayMul`, `rayPow`, `rayToWad`, `uiPoolDataAbi`, `valueToBigNumber`, `valueToZDBigNumber`, `wadToRay` |
| `@sodax/sdk/features/partners` | `PartnerFeeClaimService`, `PartnerService`, `ProtocolIntentsAbi`, `isPartnerError`, `partnerInvariant` |
| `@sodax/sdk/features/recovery` | `RecoveryService`, `isRecoveryError`, `recoveryInvariant` |
| `@sodax/sdk/features/sponsoring` | `SPONSOR_CONFIG_TTL_MS`, `STELLAR_BASE_RESERVE_TTL_MS`, `STELLAR_TRUSTLINE_MIN_XLM_STROOPS`, `SponsoringService`, `classifySponsorError`, `isSponsoringConfigError`, `isSponsoringLookupError`, `isSponsoringOrchestrationError`, `sponsoringInvariant` |
| `@sodax/sdk/features/staking` | `StakingLogic`, `StakingService`, `isStakeOrchestrationError`, `isStakingAllowanceCheckError`, `isStakingApproveError`, `isStakingCreateIntentError`, `isStakingError`, `isStakingInfoFetchError`, `isStakingOrchestrationError`, `stakedSodaAbi`, `stakingInvariant`, `stakingRouterAbi` |
| `@sodax/sdk/features/swaps` | `SPEED_TIER_SECONDS`, `SPEED_TIER_THRESHOLDS`, `SwapService`, `estimateSwapSpeedTier`, `isPostExecutionError`, `isSwapCreateIntentError`, `isSwapError`, `isSwapWithApprovalError`, `summarizeSwapStatus`, `swapInvariant` |

### Removed names

The v2 main entry exported these names, and v3 exports them from nowhere. Each went with what it belonged to, which the sections of this guide describe: ICON and BALN migration, the Bitcoin trading wallet, and the options that moved onto the entries.

- Run-time names: `BOUND_API_HOST`, `BOUND_COMPANION_HOSTS`, `BalnSwapService`, `DEPRECATED_BOUND_HOSTS`, `ICON_CHAIN_KEYS`, `ICON_CHAIN_KEYS_SET`, `ICON_TX_RESULT_WAIT_MAX_RETRY`, `IconSpokeService`, `IcxMigrationService`, `LockupMultiplier`, `LockupPeriod`, `RadfiApiError`, `RadfiProvider`, `balnSwapAbi`, `calcOpReturnOutputVbytes`, `canonicalizeBitcoinAddress`, `encodeBtcPayloadToBytes`, `estimateBitcoinTxSize`, `getIconAddressBytes`, `iconSupportedTokens`, `isBalnMigrateParams`, `isIconAddress`, `isIconChainKey`, `isIconChainKeyType`, `isIcxCreateRevertMigrationParams`, `isIcxMigrateParams`, `isJsonRpcPayloadResponse`, `isMigrationLookupError`, `isNativeBitcoinToken`, `isNativeBitcoinTransfer`, `isResponseAddressType`, `isResponseSigningType`, `isRevertMigrationOrchestrationError`, `isValidBitcoinAddress`, `normalizePsbtToBase64`, `normalizeSignatureToBase64`, `requestAddress`, `requestJsonRpc`, `requestSigning`
- Types: `BalnLockParams`, `BalnMigrateAction`, `BalnMigrateParams`, `BalnSwapAbi`, `BalnSwapServiceConstructorParams`, `BitcoinBoundExtras`, `BitcoinBoundExtrasV2`, `BitcoinFee`, `BitcoinRpcConfig`, `BitcoinTransactionInput`, `BitcoinTransactionOutput`, `BitcoinTransactionResult`, `BitcoinTransactionStatus`, `BitcoinUTXO`, `BridgeClientOptions`, `BtcPayload`, `DetailedLock`, `HanaWalletRequestEvent`, `HanaWalletResponseEvent`, `IIconWalletProvider`, `IconAddress`, `IconChainKey`, `IconContractAddress`, `IconEoaAddress`, `IconGasEstimate`, `IconJsonRpcVersion`, `IconRawTransaction`, `IconReturnType`, `IconSpokeChainConfig`, `IconTransactionResult`, `IcxCallTransaction`, `IcxCreateRevertMigrationParams`, `IcxMigrateAction`, `IcxMigrateParams`, `IcxMigrationServiceConstructorParams`, `IcxRawTransaction`, `IcxRevertMigrationAction`, `IcxRevertMigrationParams`, `IcxTokenType`, `JsonRpcPayloadResponse`, `MigrationLookupError`, `MigrationLookupErrorCode`, `OnDemandBtcPayload`, `OnDemandRelayData`, `RadfiAuthResult`, `RadfiBuildTxResponse`, `RadfiConfig`, `RadfiDepositTxResponse`, `RadfiErrorBody`, `RadfiHost`, `RadfiMaxSpentResponse`, `RadfiOptions`, `RadfiProviderOptions`, `RadfiResponseEnvelope`, `RadfiSignContext`, `RadfiSigner`, `RadfiTradingWallet`, `RadfiUtxo`, `RadfiUtxoListResponse`, `RadfiWalletBalance`, `RelayRequestDetail`, `RelayRequestSigning`, `ResponseAddressType`, `ResponseSigningType`, `RevertMigrationOrchestrationError`, `RevertMigrationOrchestrationErrorCode`, `SwapsClientOptions`, `UTXO`, `UnstakeRequest`, `WalletMode`
