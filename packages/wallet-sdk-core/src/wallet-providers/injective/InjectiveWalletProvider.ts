import { Buffer } from 'buffer';
import {
  MsgExecuteContract,
  MsgExecuteContractCompat,
  MsgExecuteContractPb,
  MsgBroadcasterWithPk,
  createTransaction,
  PrivateKey,
  getInjectiveSignerAddress,
  getNetworkEndpoints,
  SignDoc,
  TxBody,
  TxGrpcApi,
  TxRaw,
  type NetworkEndpoints,
  type TxResponse,
} from '@sodax/injective-sdk';
import type {
  Hex,
  JsonObject,
  InjectiveCoin,
  IInjectiveWalletProvider,
  InjectiveEoaAddress,
  InjectiveExecuteResponse,
  InjectiveRawTransaction,
} from '@sodax/types';
import { BaseWalletProvider } from '../BaseWalletProvider.js';
import type {
  BrowserExtensionInjectiveWalletConfig,
  InjectiveWallet,
  InjectiveWalletConfig,
  InjectiveWalletDefaults,
  SecretInjectiveWalletConfig,
} from './types.js';

export function isBrowserExtensionInjectiveWalletConfig(
  config: InjectiveWalletConfig,
): config is BrowserExtensionInjectiveWalletConfig {
  return 'msgBroadcaster' in config;
}

export function isSecretInjectiveWalletConfig(config: InjectiveWalletConfig): config is SecretInjectiveWalletConfig {
  return (
    'secret' in config &&
    typeof config.secret === 'object' &&
    (('privateKey' in config.secret && typeof config.secret.privateKey === 'string') ||
      ('mnemonics' in config.secret && typeof config.secret.mnemonics === 'string')) &&
    'network' in config &&
    'chainId' in config
  );
}

function txResponseToExecuteResponse(txResult: TxResponse): InjectiveExecuteResponse {
  return {
    height: txResult.height === undefined ? undefined : Number(txResult.height),
    transactionHash: txResult.txHash,
  };
}

const COSMWASM_MSG_EXECUTE_CONTRACT_TYPE_URL = '/cosmwasm.wasm.v1.MsgExecuteContract';

/**
 * Rebuilds the execute messages from proto `bodyBytes`, because an EVM wallet signs EIP-712 built from messages and
 * cannot sign a raw Cosmos SignDoc. The on-chain effect is identical.
 */
function decodeInjectiveExecuteMsgs(bodyBytes: Uint8Array): MsgExecuteContractCompat[] {
  const { messages } = TxBody.fromBinary(bodyBytes);
  return messages.map(message => {
    if (message.typeUrl !== COSMWASM_MSG_EXECUTE_CONTRACT_TYPE_URL) {
      throw new Error(`Injective: cannot rebuild message type ${message.typeUrl} for browser signing.`);
    }
    const { sender, contract, msg, funds } = MsgExecuteContractPb.fromBinary(message.value);
    return MsgExecuteContractCompat.fromJSON({
      contractAddress: contract,
      sender,
      msg: JSON.parse(Buffer.from(msg).toString('utf8')),
      funds: funds.map(coin => ({ denom: coin.denom, amount: coin.amount })),
    });
  });
}

export class InjectiveWalletProvider
  extends BaseWalletProvider<InjectiveWalletDefaults>
  implements IInjectiveWalletProvider
{
  public readonly chainType = 'INJECTIVE' as const;
  public wallet: InjectiveWallet;
  private readonly endpoints: NetworkEndpoints;

  constructor(config: InjectiveWalletConfig) {
    super(config.defaults);

    if (isBrowserExtensionInjectiveWalletConfig(config)) {
      this.wallet = { msgBroadcaster: config.msgBroadcaster };
      this.endpoints = config.msgBroadcaster.endpoints;
      return;
    }

    if (isSecretInjectiveWalletConfig(config)) {
      let privateKey: PrivateKey;
      if ('privateKey' in config.secret) {
        privateKey = PrivateKey.fromPrivateKey(config.secret.privateKey);
      } else if ('mnemonics' in config.secret) {
        privateKey = PrivateKey.fromMnemonic(config.secret.mnemonics);
      } else {
        throw new Error('Invalid Secret Injective wallet config');
      }
      this.wallet = { msgBroadcaster: new MsgBroadcasterWithPk({ privateKey, network: config.network }) };
      this.endpoints = getNetworkEndpoints(config.network);
      return;
    }

    throw new Error('Invalid Injective wallet config');
  }

  /**
   * Builds an unbroadcast Injective transaction for a CosmWasm contract call.
   *
   * @param _ Unused; kept for compatibility with spoke providers that take a signer public key here. Pass `""`.
   * @param memo Falls back to `defaults.defaultMemo`, then `""`.
   */
  async getRawTransaction(
    chainId: string,
    _: string,
    senderAddress: string,
    contractAddress: string,
    msg: JsonObject,
    memo?: string,
    options?: InjectiveWalletDefaults,
  ): Promise<InjectiveRawTransaction> {
    const policy = this.mergeDefaults(options);
    const funds = policy.defaultFunds ?? [];
    const finalMemo = memo ?? policy.defaultMemo ?? '';
    const sequence = policy.sequence ?? 0;
    const accountNumber = policy.accountNumber ?? 0;

    const msgExec = MsgExecuteContract.fromJSON({
      contractAddress,
      sender: senderAddress,
      msg: msg as object,
      funds,
    });
    const { txRaw } = createTransaction({
      message: msgExec,
      memo: finalMemo,
      pubKey: await this.getWalletPubKey(),
      sequence,
      accountNumber,
      chainId,
    });

    return {
      from: senderAddress as Hex,
      to: contractAddress as Hex,
      signedDoc: {
        bodyBytes: txRaw.bodyBytes,
        chainId,
        accountNumber: BigInt(accountNumber),
        authInfoBytes: txRaw.authInfoBytes,
      },
    };
  }

  async getWalletAddress(): Promise<InjectiveEoaAddress> {
    if (this.wallet.msgBroadcaster instanceof MsgBroadcasterWithPk) {
      return getInjectiveSignerAddress(this.wallet.msgBroadcaster.privateKey.toAddress().toBech32());
    }
    const addresses = await this.wallet.msgBroadcaster.walletStrategy.getAddresses();
    const injectiveAddresses = addresses.map(getInjectiveSignerAddress);
    if (injectiveAddresses.length <= 0 || injectiveAddresses[0] === undefined) {
      return Promise.reject(new Error('Wallet address not found'));
    }

    return injectiveAddresses[0];
  }

  async getWalletPubKey(): Promise<string> {
    if (this.wallet.msgBroadcaster instanceof MsgBroadcasterWithPk) {
      return this.wallet.msgBroadcaster.privateKey.toPublicKey().toString();
    }
    const pubKey = await this.wallet.msgBroadcaster.walletStrategy.getPubKey();
    if (pubKey === undefined) {
      return Promise.reject(new Error('Wallet public key not found'));
    }
    return pubKey;
  }

  async execute(
    senderAddress: string,
    contractAddress: string,
    msg: JsonObject,
    funds?: InjectiveCoin[],
    options?: InjectiveWalletDefaults,
  ): Promise<InjectiveExecuteResponse> {
    const policy = this.mergeDefaults(options);
    const finalFunds = funds ?? policy.defaultFunds ?? [];
    // Some broadcasters treat an empty memo differently from an absent one, so pass it only when configured.
    const memoOverride = policy.defaultMemo === undefined ? {} : { memo: policy.defaultMemo };

    const msgExec = MsgExecuteContractCompat.fromJSON({
      contractAddress,
      sender: senderAddress,
      msg: msg as object,
      funds: finalFunds,
    });

    let txResult: TxResponse;

    if (this.wallet.msgBroadcaster instanceof MsgBroadcasterWithPk) {
      txResult = await this.wallet.msgBroadcaster.broadcast({ msgs: msgExec, ...memoOverride });
    } else {
      txResult = await this.wallet.msgBroadcaster.broadcastWithFeeDelegation({
        msgs: msgExec,
        injectiveAddress: await this.getWalletAddress(),
        ...memoOverride,
      });
    }

    return txResponseToExecuteResponse(txResult);
  }

  /**
   * Broadcasts a signed, proto-encoded Cosmos `TxRaw` and returns its hash.
   *
   * @throws {Error} if the node rejects the transaction (non-zero result code).
   */
  async sendTransaction(signedTxRaw: Uint8Array): Promise<string> {
    const txRaw = TxRaw.fromBinary(signedTxRaw);
    const res = await new TxGrpcApi(this.endpoints.grpc).broadcast(txRaw);
    if (res.code !== 0) {
      throw new Error(`Injective broadcast failed (code ${res.code}): ${res.rawLog}`);
    }
    return res.txHash;
  }

  /**
   * Signs and broadcasts an unsigned transaction (e.g. from the Swaps API), returning its hash. A private key keeps the
   * exact fee; browser wallets re-broadcast the decoded messages, so gas and fee are recomputed.
   */
  async signAndSendTransaction(tx: InjectiveRawTransaction): Promise<string> {
    const { bodyBytes, authInfoBytes, chainId, accountNumber } = tx.signedDoc;
    const signerAddress = await this.getWalletAddress();
    if (tx.from !== signerAddress) {
      throw new Error(`Injective: cannot sign transaction for ${tx.from} with wallet ${signerAddress}.`);
    }

    if (this.wallet.msgBroadcaster instanceof MsgBroadcasterWithPk) {
      const signBytes = SignDoc.toBinary(SignDoc.create({ bodyBytes, authInfoBytes, chainId, accountNumber }));
      const signature = this.wallet.msgBroadcaster.privateKey.sign(signBytes);
      const signedTxRaw = TxRaw.create({ bodyBytes, authInfoBytes, signatures: [signature] });
      return this.sendTransaction(TxRaw.toBinary(signedTxRaw));
    }

    const msgs = decodeInjectiveExecuteMsgs(bodyBytes);
    const txResult = await this.wallet.msgBroadcaster.broadcastWithFeeDelegation({
      msgs,
      injectiveAddress: signerAddress,
    });
    return txResult.txHash;
  }
}
