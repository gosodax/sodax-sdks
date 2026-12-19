import {
  Query,
  QueryAccountRequest,
  type QueryAccountResponse,
} from '../../../proto/core/cosmos/auth/v1beta1/query_pb.js';
import { PubKey } from '../../../proto/core/injective/crypto/v1beta1/ethsecp256k1/keys_pb.js';
import { EthAccount } from '../../../proto/core/injective/types/v1beta1/account_pb.js';
import { GeneralException } from '../../../exceptions/index.js';
import { uint8ArrayToBase64 } from '../../utils/encoding.js';
import { BaseGrpcConsumer } from '../base/BaseGrpcConsumer.js';

export interface AuthBaseAccount {
  address: string;
  pubKey?: { key: string; typeUrl: string };
  accountNumber: number;
  sequence: number;
}

export class ChainGrpcAuthApi extends BaseGrpcConsumer {
  protected module = 'auth';

  /** Fetches an Injective (`EthAccount`) account; the public key is returned base64-encoded. */
  async fetchAccount(address: string): Promise<{ baseAccount: AuthBaseAccount }> {
    const response = await this.executeGrpcCall<QueryAccountRequest, QueryAccountResponse>(
      Query,
      'Account',
      QueryAccountRequest.create({ address }),
    );
    const baseAccount = response.account && EthAccount.fromBinary(response.account.value).baseAccount;

    if (!baseAccount) {
      throw new GeneralException(new Error(`Account ${address} has no base account`));
    }

    const { pubKey } = baseAccount;

    return {
      baseAccount: {
        address: baseAccount.address,
        pubKey: pubKey
          ? { key: uint8ArrayToBase64(PubKey.fromBinary(pubKey.value).key), typeUrl: pubKey.typeUrl }
          : undefined,
        accountNumber: Number(baseAccount.accountNumber),
        sequence: Number(baseAccount.sequence),
      },
    };
  }
}
