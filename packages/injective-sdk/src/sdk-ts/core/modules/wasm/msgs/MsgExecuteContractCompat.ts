import { MsgExecuteContractCompat as MsgExecuteContractCompatPb } from '../../../../../proto/core/injective/wasmx/v1/tx_pb.js';
import { safeBigIntStringify } from '../../../../utils/encoding.js';
import { MsgBase } from '../../MsgBase.js';
import { type ExecuteContractParams, getExecuteMsgObject, toFundsArray } from './shared.js';

type MsgExecuteContractCompatAmino = { sender: string; contract: string; msg: string; funds: string };

/**
 * `/injective.wasmx.v1.MsgExecuteContractCompat`: `msg` and `funds` travel as strings, which keeps the message
 * EIP-712 friendly for Ethereum wallets.
 */
export class MsgExecuteContractCompat extends MsgBase<
  ExecuteContractParams,
  MsgExecuteContractCompatPb,
  MsgExecuteContractCompatAmino
> {
  static fromJSON(params: ExecuteContractParams): MsgExecuteContractCompat {
    return new MsgExecuteContractCompat(params);
  }

  public toProto(): MsgExecuteContractCompatPb {
    const { params } = this;
    const funds = params.funds
      ? toFundsArray(params.funds)
          .map(coin => `${coin.amount}${coin.denom}`)
          .join(',')
      : '0';

    return MsgExecuteContractCompatPb.create({
      sender: params.sender,
      contract: params.contractAddress,
      msg: safeBigIntStringify(getExecuteMsgObject(params)),
      funds,
    });
  }

  public toAmino(): { type: string; value: MsgExecuteContractCompatAmino } {
    const proto = this.toProto();

    return {
      type: 'wasmx/MsgExecuteContractCompat',
      value: { sender: proto.sender, contract: proto.contract, msg: proto.msg, funds: proto.funds },
    };
  }

  public toWeb3Gw(): MsgExecuteContractCompatAmino & { '@type': string } {
    return { '@type': '/injective.wasmx.v1.MsgExecuteContractCompat', ...this.toAmino().value };
  }

  public toDirectSign(): { type: string; message: MsgExecuteContractCompatPb } {
    return { type: '/injective.wasmx.v1.MsgExecuteContractCompat', message: this.toProto() };
  }

  public toBinary(): Uint8Array {
    return MsgExecuteContractCompatPb.toBinary(this.toProto());
  }
}
