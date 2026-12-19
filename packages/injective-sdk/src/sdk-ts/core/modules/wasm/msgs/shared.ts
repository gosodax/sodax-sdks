import { GeneralException } from '../../../../../exceptions/index.js';
import type { Coin } from '../../../../../ts-types/index.js';

export interface ExecuteContractParams {
  /** Funds must be lexicographically sorted by denom. */
  funds?: Coin | Coin[];
  sender: string;
  contractAddress: string;
  /** Builds `{ [action]: msg }`. */
  exec?: { msg: object; action: string };
  /** Arbitrary execute message. */
  msg?: object;
}

export const toFundsArray = (funds: ExecuteContractParams['funds']): Coin[] =>
  funds === undefined ? [] : Array.isArray(funds) ? funds : [funds];

export const getExecuteMsgObject = (params: ExecuteContractParams): object => {
  if (params.exec) {
    return { [params.exec.action]: params.exec.msg };
  }

  if (params.msg) {
    return params.msg;
  }

  throw new GeneralException(new Error('Please provide at least one exec argument'));
};
