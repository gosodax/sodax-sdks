import type {
  ChainId,
  EvmChainId,
  MsgBroadcasterWithPk,
  MsgExecuteContractCompat,
  Network,
  NetworkEndpoints,
  TxResponse,
} from '@sodax/injective-sdk';
import type { InjectiveCoin } from '@sodax/types';

/**
 * Per-call options shallow-merge over these. `msgBroadcaster` options apply at construction only, because the upstream
 * broadcaster cannot be reconfigured.
 */
export type InjectiveWalletDefaults = {
  /** Coins attached when the caller supplies no funds. */
  defaultFunds?: InjectiveCoin[];
  defaultMemo?: string;
  /**
   * Sequence override for `createTransaction`.
   *
   * @default 0
   */
  sequence?: number;
  /**
   * Account number override for `createTransaction`.
   *
   * @default 0
   */
  accountNumber?: number;
};

/** The parts of a browser-wallet `MsgBroadcaster` the provider calls, structural so any compatible broadcaster fits. */
export interface MsgBroadcaster {
  endpoints: NetworkEndpoints;
  walletStrategy: {
    getAddresses: () => Promise<string[]>;
    getPubKey: () => Promise<string | undefined>;
  };
  broadcastWithFeeDelegation: (tx: {
    msgs: MsgExecuteContractCompat | MsgExecuteContractCompat[];
    injectiveAddress: string;
    memo?: string;
  }) => Promise<TxResponse>;
}

export type BrowserExtensionInjectiveWalletConfig = {
  msgBroadcaster: MsgBroadcaster;
  defaults?: InjectiveWalletDefaults;
};

/**
 * Private-key configuration. Credentials nest under `secret`, which takes either `{ privateKey }` or a BIP-39 phrase as
 * `{ mnemonics }`.
 */
export type SecretInjectiveWalletConfig = {
  secret: { privateKey: string } | { mnemonics: string };
  chainId: ChainId;
  network: Network;
  /** Reserved for future EVM support on Injective; currently ignored. */
  evmOptions?: {
    evmChainId: EvmChainId;
    rpcUrl: `http${string}`;
  };
  defaults?: InjectiveWalletDefaults;
};

export type InjectiveWalletConfig = BrowserExtensionInjectiveWalletConfig | SecretInjectiveWalletConfig;

export type InjectiveWallet = {
  msgBroadcaster: MsgBroadcaster | MsgBroadcasterWithPk;
};
