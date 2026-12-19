import { GeneralException } from '../../../../exceptions/index.js';
import { type Network, type NetworkEndpoints, getNetworkEndpoints } from '../../../../networks/index.js';
import { ChainId } from '../../../../ts-types/index.js';
import { DEFAULT_BLOCK_TIMEOUT_HEIGHT, getStdFee } from '../../../../utils/fee.js';
import { ChainGrpcAuthApi } from '../../../client/chain/ChainGrpcAuthApi.js';
import { ChainGrpcTendermintApi } from '../../../client/chain/ChainGrpcTendermintApi.js';
import { getGasOptionsBasedOnMessage } from '../../../utils/msgs.js';
import { ofacList } from '../../../utils/ofac.js';
import type { PrivateKey } from '../../accounts/PrivateKey.js';
import type { Msgs } from '../../modules/msgs.js';
import { type TxResponse, TxGrpcApi } from '../api/TxGrpcApi.js';
import { createTransaction } from '../tx.js';

export interface MsgBroadcasterWithPkOptions {
  network: Network;
  privateKey: PrivateKey;
}

/**
 * Signs with a private key and broadcasts over gRPC: fetches the account and latest block, builds the tx with
 * the message-based gas limit and a 60-block timeout, signs it and waits for inclusion.
 * Upstream also offers simulation, REST transport and fee delegation; SODAX uses none of them.
 */
export class MsgBroadcasterWithPk {
  public readonly endpoints: NetworkEndpoints;
  public readonly chainId: ChainId;
  public readonly privateKey: PrivateKey;

  constructor({ network, privateKey }: MsgBroadcasterWithPkOptions) {
    this.endpoints = getNetworkEndpoints(network);
    this.chainId = network.startsWith('testnet') ? ChainId.Testnet : ChainId.Mainnet;
    this.privateKey = privateKey;
  }

  async broadcast({ msgs, memo }: { msgs: Msgs | Msgs[]; memo?: string }): Promise<TxResponse> {
    const { privateKey, endpoints, chainId } = this;
    const txTimeout = DEFAULT_BLOCK_TIMEOUT_HEIGHT;
    const messages = Array.isArray(msgs) ? msgs : [msgs];
    const sender = privateKey.toAddress();

    if (ofacList.includes(sender.toHex().toLowerCase())) {
      throw new GeneralException(new Error('You cannot execute this transaction'));
    }

    const [{ baseAccount }, latestHeight] = await Promise.all([
      new ChainGrpcAuthApi(endpoints.grpc).fetchAccount(sender.toBech32()),
      new ChainGrpcTendermintApi(endpoints.grpc).fetchLatestBlockHeight(),
    ]);
    const { gas } = getGasOptionsBasedOnMessage({ msgs: messages, simulateTx: false });

    const { signBytes, txRaw } = createTransaction({
      memo: memo || '',
      message: messages,
      fee: getStdFee({ gas }),
      timeoutHeight: Number(latestHeight) + txTimeout,
      pubKey: privateKey.toPublicKey().toBase64(),
      sequence: baseAccount.sequence,
      accountNumber: baseAccount.accountNumber,
      chainId,
    });
    txRaw.signatures = [privateKey.sign(signBytes)];

    const txResponse = await new TxGrpcApi(endpoints.grpc).broadcast(txRaw, { txTimeout });

    if (txResponse.code !== 0) {
      throw new GeneralException(
        new Error(`Transaction failed to be broadcasted - ${txResponse.rawLog} - ${txResponse.txHash}`),
      );
    }

    return txResponse;
  }
}
