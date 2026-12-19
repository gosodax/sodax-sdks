import {
  Query,
  QuerySmartContractStateRequest,
  type QuerySmartContractStateResponse,
} from '../../../proto/core/cosmwasm/wasm/v1/query_pb.js';
import { base64ToUint8Array, toBase64 } from '../../utils/encoding.js';
import { BaseGrpcConsumer } from '../base/BaseGrpcConsumer.js';

export class ChainGrpcWasmApi extends BaseGrpcConsumer {
  protected module = 'wasm';

  /** @param query - base64 JSON query (e.g. from `toBase64`) or the query object itself. */
  async fetchSmartContractState(
    contractAddress: string,
    query?: string | object,
  ): Promise<QuerySmartContractStateResponse> {
    const request = QuerySmartContractStateRequest.create({ address: contractAddress });

    if (query) {
      request.queryData = base64ToUint8Array(typeof query === 'string' ? query : toBase64(query));
    }

    return this.executeGrpcCall(Query, 'SmartContractState', request);
  }
}
