import { Address } from './Address.js';

/** `account` as returned by the Cosmos REST `/cosmos/auth/v1beta1/accounts/{address}` endpoint. */
export interface BaseAccountRestResponse {
  address: string;
  pub_key?: { '@type': string; key: string } | null;
  account_number?: string;
  sequence?: string;
}

export class BaseAccount extends Address {
  public accountNumber: number;
  public sequence: number;
  public pubKey: { type: string; key: string };

  constructor({
    address,
    accountNumber,
    sequence,
    pubKey,
  }: {
    address: string;
    accountNumber: number;
    sequence: number;
    pubKey: { type: string; key: string };
  }) {
    super(address);
    this.accountNumber = accountNumber;
    this.sequence = sequence;
    this.pubKey = pubKey;
  }

  static fromRestCosmosApi(accountResponse: BaseAccountRestResponse): BaseAccount {
    return new BaseAccount({
      address: accountResponse.address,
      accountNumber: accountResponse.account_number ? Number.parseInt(accountResponse.account_number, 10) : 0,
      sequence: accountResponse.sequence ? Number.parseInt(accountResponse.sequence, 10) : 0,
      pubKey: accountResponse.pub_key
        ? { type: accountResponse.pub_key['@type'], key: accountResponse.pub_key.key }
        : { type: '', key: '' },
    });
  }
}
