/**
 * Copyright (c) Whales Corp.
 * All Rights Reserved.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { Buffer } from 'buffer';
import type { Address } from '../address/Address.js';
import { contractAddress } from '../address/contractAddress.js';
import { beginCell } from '../boc/Builder.js';
import { Cell } from '../boc/Cell.js';
import type { TonClient } from '../client/TonClient.js';
import { sign } from '../crypto/ed25519.js';
import {
  external,
  type MessageRelaxed,
  SendMode,
  storeInline,
  storeMessage,
  storeMessageRelaxed,
} from '../types/Message.js';
import type { Maybe } from '../utils/maybe.js';

const WALLET_V4R2_CODE =
  'te6ccgECFAEAAtQAART/APSkE/S88sgLAQIBIAIDAgFIBAUE+PKDCNcYINMf0x/THwL4I7vyZO1E0NMf0x/T//QE0VFDuvKhUVG68qIF+QFUEGT5EPKj+AAkpMjLH1JAyx9SMMv/UhD0AMntVPgPAdMHIcAAn2xRkyDXSpbTB9QC+wDoMOAhwAHjACHAAuMAAcADkTDjDQOkyMsfEssfy/8QERITAubQAdDTAyFxsJJfBOAi10nBIJJfBOAC0x8hghBwbHVnvSKCEGRzdHK9sJJfBeAD+kAwIPpEAcjKB8v/ydDtRNCBAUDXIfQEMFyBAQj0Cm+hMbOSXwfgBdM/yCWCEHBsdWe6kjgw4w0DghBkc3RyupJfBuMNBgcCASAICQB4AfoA9AQw+CdvIjBQCqEhvvLgUIIQcGx1Z4MesXCAGFAEywUmzxZY+gIZ9ADLaRfLH1Jgyz8gyYBA+wAGAIpQBIEBCPRZMO1E0IEBQNcgyAHPFvQAye1UAXKwjiOCEGRzdHKDHrFwgBhQBcsFUAPPFiP6AhPLassfyz/JgED7AJJfA+ICASAKCwBZvSQrb2omhAgKBrkPoCGEcNQICEekk30pkQzmkD6f+YN4EoAbeBAUiYcVnzGEAgFYDA0AEbjJftRNDXCx+AA9sp37UTQgQFA1yH0BDACyMoHy//J0AGBAQj0Cm+hMYAIBIA4PABmtznaiaEAga5Drhf/AABmvHfaiaEAQa5DrhY/AAG7SB/oA1NQi+QAFyMoHFcv/ydB3dIAYyMsFywIizxZQBfoCFMtrEszMyXP7AMhAFIEBCPRR8qcCAHCBAQjXGPoA0z/IVCBHgQEI9FHyp4IQbm90ZXB0gBjIywXLAlAGzxZQBPoCFMtqEssfyz/Jc/sAAgBsgQEI1xj6ANM/MFIkgQEI9Fnyp4IQZHN0cnB0gBjIywXLAlAFzxZQA/oCE8tqyx8Syz/Jc/sAAAr0AMntVA==';

export type WalletV4TransferArgs = {
  seqno: number;
  secretKey: Buffer;
  messages: MessageRelaxed[];
  sendMode?: Maybe<number>;
  /** Unix time the transfer stops being valid. Default: 60 seconds from now. */
  timeout?: Maybe<number>;
};

/** wallet-v4R2. Upstream's plugin actions, external signers and signature domains are not carried over. */
export class WalletContractV4 {
  static create(args: { workchain: number; publicKey: Buffer; walletId?: Maybe<number> }): WalletContractV4 {
    return new WalletContractV4(args.workchain, args.publicKey, args.walletId);
  }

  readonly workchain: number;
  readonly publicKey: Buffer;
  readonly address: Address;
  readonly walletId: number;
  readonly init: { data: Cell; code: Cell };

  private constructor(workchain: number, publicKey: Buffer, walletId?: Maybe<number>) {
    this.workchain = workchain;
    this.publicKey = publicKey;
    this.walletId = walletId ?? 698983191 + workchain;

    const [code] = Cell.fromBoc(Buffer.from(WALLET_V4R2_CODE, 'base64'));
    if (!code) throw new Error('wallet-v4R2 code cell failed to decode');
    const data = beginCell()
      .storeUint(0, 32) // Seqno
      .storeUint(this.walletId, 32)
      .storeBuffer(this.publicKey)
      .storeBit(0) // Empty plugins dict
      .endCell();
    this.init = { code, data };
    this.address = contractAddress(workchain, { code, data });
  }

  /** The wallet's seqno, or 0 before it is deployed. */
  async getSeqno(client: TonClient): Promise<number> {
    if ((await client.getContractStatus(this.address)) !== 'active') {
      return 0;
    }
    return client.runMethodNumber(this.address, 'seqno');
  }

  /** The signed external-message body of a transfer. */
  createTransfer(args: WalletV4TransferArgs): Cell {
    const signingMessage = beginCell()
      .storeUint(this.walletId, 32)
      .storeUint(args.timeout || Math.floor(Date.now() / 1e3) + 60, 32)
      .storeUint(args.seqno, 32)
      .storeUint(0, 8); // op: simple send
    for (const m of args.messages) {
      signingMessage.storeUint(args.sendMode ?? SendMode.NONE, 8);
      signingMessage.storeRef(beginCell().store(storeMessageRelaxed(m)));
    }
    const unsigned = signingMessage.endCell();
    const signed = beginCell().storeBuffer(sign(unsigned.hash(), args.secretKey));
    storeInline(signed, unsigned);
    return signed.endCell();
  }

  /** The BoC of the external message carrying a transfer; it includes the StateInit when `deploy` is set. */
  externalTransferBoc(transfer: Cell, deploy: boolean): Buffer {
    const message = external({ to: this.address, init: deploy ? this.init : null, body: transfer });
    return beginCell().store(storeMessage(message)).endCell().toBoc();
  }

  /** Signs a transfer and sends it, attaching the StateInit while the wallet is not yet deployed. */
  async sendTransfer(client: TonClient, args: WalletV4TransferArgs): Promise<void> {
    const transfer = this.createTransfer(args);
    const deployed = (await client.getContractStatus(this.address)) === 'active';
    await client.sendFile(this.externalTransferBoc(transfer, !deployed));
  }
}
