# Migrating from v2 to v3

v3 keeps the v2 API except for the breaking changes listed here. Each section says what was removed or changed and what to do instead.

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
| XDR values expose fields as methods: `op.body().invokeHostFunctionOp().hostFunction()`, `signature.signature()` | Fields are properties: check `op.body.type === 'invokeHostFunction'`, then read `op.body.invokeHostFunctionOp.hostFunction`; `signature.signature` is a `Signature` whose bytes are `signature.signature.value` |
| XDR serialization: `op.toXDR('base64')` | `op.toXdr('base64')` |
| `Keypair.sign`, `Keypair.rawPublicKey` and `Transaction.hash()` return `Buffer` | They return `Uint8Array`; wrap with `Buffer.from(x)` where you need `Buffer` methods such as `.toString('hex')` |
