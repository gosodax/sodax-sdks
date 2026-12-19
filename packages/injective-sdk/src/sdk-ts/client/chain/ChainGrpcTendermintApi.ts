import {
  GetLatestBlockRequest,
  type GetLatestBlockResponse,
  Service,
} from '../../../proto/core/cosmos/base/tendermint/v1beta1/query_pb.js';
import { BaseGrpcConsumer } from '../base/BaseGrpcConsumer.js';

export class ChainGrpcTendermintApi extends BaseGrpcConsumer {
  protected module = 'tendermint';

  /** Latest block height (bigint), from the SDK block when present. */
  async fetchLatestBlockHeight(): Promise<bigint> {
    const response = await this.executeGrpcCall<GetLatestBlockRequest, GetLatestBlockResponse>(
      Service,
      'GetLatestBlock',
      GetLatestBlockRequest.create(),
    );
    const header = (response.sdkBlock ?? response.block)?.header;

    if (!header) {
      throw new Error('Latest block has no header');
    }

    return header.height;
  }
}
