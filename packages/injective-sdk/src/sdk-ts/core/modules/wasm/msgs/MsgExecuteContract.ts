import { Coin as CoinPb } from '../../../../../proto/core/cosmos/base/v1beta1/coin_pb.js';
import { MsgExecuteContract as MsgExecuteContractPb } from '../../../../../proto/core/cosmwasm/wasm/v1/tx_pb.js';
import { fromUtf8, safeBigIntStringify } from '../../../../utils/encoding.js';
import { MsgBase } from '../../MsgBase.js';
import { type ExecuteContractParams, getExecuteMsgObject, toFundsArray } from './shared.js';

type MsgExecuteContractAmino = { sender: string; contract: string; msg: object; funds: CoinPb[] };

/** `/cosmwasm.wasm.v1.MsgExecuteContract`: `msg` travels as UTF-8 JSON bytes. */
export class MsgExecuteContract extends MsgBase<ExecuteContractParams, MsgExecuteContractPb, MsgExecuteContractAmino> {
  static fromJSON(params: ExecuteContractParams): MsgExecuteContract {
    return new MsgExecuteContract(params);
  }

  public toProto(): MsgExecuteContractPb {
    const { params } = this;

    return MsgExecuteContractPb.create({
      sender: params.sender,
      contract: params.contractAddress,
      msg: fromUtf8(safeBigIntStringify(getExecuteMsgObject(params))),
      funds: toFundsArray(params.funds).map(coin => CoinPb.create({ denom: coin.denom, amount: coin.amount })),
    });
  }

  public toAmino(): { type: string; value: MsgExecuteContractAmino } {
    const proto = this.toProto();

    return {
      type: 'wasm/MsgExecuteContract',
      value: {
        sender: proto.sender,
        contract: proto.contract,
        msg: getExecuteMsgObject(this.params),
        funds: proto.funds,
      },
    };
  }

  public toWeb3Gw(): MsgExecuteContractAmino & { '@type': string } {
    return { '@type': '/cosmwasm.wasm.v1.MsgExecuteContract', ...this.toAmino().value };
  }

  public toDirectSign(): { type: string; message: MsgExecuteContractPb } {
    return { type: '/cosmwasm.wasm.v1.MsgExecuteContract', message: this.toProto() };
  }

  public toBinary(): Uint8Array {
    return MsgExecuteContractPb.toBinary(this.toProto());
  }
}
