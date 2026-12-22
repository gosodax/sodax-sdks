type WalletErrorName =
  | 'WalletAccountError'
  | 'WalletConfigError'
  | 'WalletConnectionError'
  | 'WalletDisconnectedError'
  | 'WalletDisconnectionError'
  | 'WalletNotConnectedError'
  | 'WalletNotReadyError'
  | 'WalletNotSelectedError'
  | 'WalletPublicKeyError'
  | 'WalletSendTransactionError'
  | 'WalletSignInError'
  | 'WalletSignMessageError'
  | 'WalletSignTransactionError';

/** A wallet failure, named as in `@solana/wallet-adapter-base`; `error` holds what the wallet threw. */
export class WalletError extends Error {
  override readonly name: WalletErrorName;
  readonly error?: unknown;

  constructor(name: WalletErrorName, error?: unknown) {
    super(messageOf(error));
    this.name = name;
    this.error = error;
  }

  /** Wraps what a wallet threw, unless it is a `WalletError` already. */
  static from(name: WalletErrorName, error: unknown): WalletError {
    return error instanceof WalletError ? error : new WalletError(name, error);
  }
}

/** Wallets also throw plain objects that carry a message. */
function messageOf(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null || !('message' in error)) return undefined;
  return typeof error.message === 'string' ? error.message : undefined;
}
