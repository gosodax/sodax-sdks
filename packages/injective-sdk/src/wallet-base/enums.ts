/** Every wallet id upstream knows; this package ships strategies only for the EVM browser wallets, Keplr and Leap. */
export const Wallet = {
  Leap: 'leap',
  Keplr: 'keplr',
  Ninji: 'ninji',
  Magic: 'magic',
  Rabby: 'rabby',
  Privy: 'privy',
  Ledger: 'ledger',
  BitGet: 'BitGet',
  OWallet: 'owallet',
  Phantom: 'phantom',
  Rainbow: 'rainbow',
  Turnkey: 'turnkey',
  Metamask: 'metamask',
  KeplrEvm: 'keplr-evm',
  OkxWallet: 'okx-wallet',
  PrivateKey: 'private-key',
  TrustWallet: 'trust-wallet',
  TrezorBip32: 'trezor-bip32',
  TrezorBip44: 'trezor-bip44',
  Cosmostation: 'cosmostation',
  LedgerCosmos: 'ledger-cosmos',
  LedgerLegacy: 'ledger-legacy',
  WalletConnect: 'wallet-connect',
  CosmostationEth: 'cosmostation-eth',
  PrivateKeyCosmos: 'private-key-cosmos',
} as const;

export type Wallet = (typeof Wallet)[keyof typeof Wallet];

export const WalletDeviceType = {
  Mobile: 'mobile',
  Other: 'other',
  Browser: 'browser',
  Hardware: 'hardware',
} as const;

export type WalletDeviceType = (typeof WalletDeviceType)[keyof typeof WalletDeviceType];

export const WalletStrategyEmitterEventType = {
  TransactionFail: 'transaction-fail',
  TransactionSigned: 'transaction-signed',
  TransactionSignStart: 'transaction-sign-start',
  TransactionBroadcastEnd: 'transaction-broadcast-end',
  TransactionBroadcastStart: 'transaction-broadcast-start',
  TransactionBroadcastSynced: 'transaction-broadcast-synced',
  TransactionPreparationEnd: 'transaction-preparation-end',
  TransactionPreparationStart: 'transaction-preparation-start',
  WalletStrategyDisconnect: 'wallet-strategy-disconnect',
} as const;

export type WalletStrategyEmitterEventType =
  (typeof WalletStrategyEmitterEventType)[keyof typeof WalletStrategyEmitterEventType];
