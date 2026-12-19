import type { Network, NetworkEndpoints } from '../../networks/index.js';
import type { Msgs } from '../../sdk-ts/core/modules/msgs.js';
import type { ChainId, EvmChainId } from '../../ts-types/index.js';
import type { EIP712WrapperVersion } from '../../wallet-base/wallet.js';
import type { BaseWalletStrategy } from '../strategy/BaseWalletStrategy.js';

export interface MsgBroadcasterTxOptions {
  memo?: string;
  msgs: Msgs | Msgs[];
  /** Signer address, `inj1…` or `0x…`. */
  injectiveAddress?: string;
  latestHeight?: number | string;
  timeoutHeight?: number | string;
  /** Blocks to wait for the tx to be included in a block. */
  txTimeoutInBlocks?: number;
  gas?: {
    gasPrice?: string;
    /** Gas limit. */
    gas?: number;
    feePayer?: string;
    granter?: string;
  };
}

export interface MsgBroadcasterOptions {
  network: Network;
  walletStrategy: BaseWalletStrategy;
  endpoints?: NetworkEndpoints;
  chainId?: ChainId;
  evmChainId?: EvmChainId;
  /** Blocks to wait for a tx to be included in a block. */
  txTimeout?: number;
  /** Simulate (Cosmos wallets) or let the gateway estimate (EVM wallets) the gas. Default true. */
  simulateTx?: boolean;
  /** Base64 public key of the fee payer; fetched from the Web3Gateway when omitted. */
  feePayerPubKey?: string;
  txTimeoutOnFeeDelegation?: boolean;
  eip712Version?: EIP712WrapperVersion;
  gasBufferCoefficient?: number;
  httpHeaders?: Record<string, string>;
}
