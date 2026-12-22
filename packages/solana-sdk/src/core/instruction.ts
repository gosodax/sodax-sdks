import { Buffer } from 'buffer';
import { PublicKey } from './public-key.js';

export type AccountMeta = {
  pubkey: PublicKey;
  isSigner: boolean;
  isWritable: boolean;
};

type TransactionInstructionArgs = {
  keys: AccountMeta[];
  programId: PublicKey;
  data?: Buffer;
};

export class TransactionInstruction {
  keys: AccountMeta[];
  programId: PublicKey;
  data: Buffer;

  constructor({ keys, programId, data = Buffer.alloc(0) }: TransactionInstructionArgs) {
    this.keys = keys;
    this.programId = programId;
    this.data = data;
  }
}

export const SystemProgram = {
  programId: /* @__PURE__ */ new PublicKey('11111111111111111111111111111111'),
};

export const ComputeBudgetProgram = {
  programId: /* @__PURE__ */ new PublicKey('ComputeBudget111111111111111111111111111111'),

  setComputeUnitLimit({ units }: { units: number }): TransactionInstruction {
    const data = Buffer.alloc(5);
    data.writeUInt8(2, 0);
    data.writeUInt32LE(units, 1);
    return new TransactionInstruction({ keys: [], programId: this.programId, data });
  },

  setComputeUnitPrice({ microLamports }: { microLamports: number | bigint }): TransactionInstruction {
    const data = Buffer.alloc(9);
    data.writeUInt8(3, 0);
    new DataView(data.buffer, data.byteOffset).setBigUint64(1, BigInt(microLamports), true);
    return new TransactionInstruction({ keys: [], programId: this.programId, data });
  },
};
