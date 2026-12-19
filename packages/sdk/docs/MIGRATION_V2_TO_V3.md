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

## PancakeSwap dependencies replaced

v3 no longer installs `@pancakeswap/infinity-sdk`, `@pancakeswap/v3-sdk` or `@pancakeswap/swap-sdk-core`. The concentrated-liquidity helpers SODAX uses now ship inside `@sodax/sdk`. Pool and position reads, liquidity math and the supply, increase, decrease and claim calldata are unchanged; the changes below only affect code that touched the PancakeSwap classes directly.

### `@sodax/sdk`

- `PoolData.price`, `PoolData.token0` / `token1` (and the underlying tokens), `ClPositionInfo.tickLowerPrice` / `tickUpperPrice` and `EnrichedToken.token` are now SODAX's own `Price` and `Token` classes. `toSignificant`, `toFixed`, `invert`, `multiply`, `numerator`, `denominator`, `baseCurrency`, `quoteCurrency`, `scalar`, and the token fields, `equals`, `sortsBefore` and `serialize` behave as before, with the same output.
- `Price.quote`, `Price.fromDecimal`, the `Price({ baseAmount, quoteAmount })` constructor and `Token`'s `BaseCurrency` base class are gone. Read prices from the values `ClService` returns, or convert with `ClService.priceToTick` and the other `ClService` helpers.
- These classes are not assignable to the `@pancakeswap/swap-sdk-core` types. Code that annotated SDK values with them should use the SDK's own types instead, for example `PoolData['price']` or `PoolData['token0']`.
