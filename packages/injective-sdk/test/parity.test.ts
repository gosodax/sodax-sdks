import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import rawCases from './fixtures/cases.json' with { type: 'json' };
import raw11814 from './fixtures/upstream-1.18.14.json' with { type: 'json' };
import raw1217 from './fixtures/upstream-1.21.7.json' with { type: 'json' };
import {
  MsgExecuteContract,
  MsgExecuteContractCompat,
  PrivateKey,
  createTransaction,
  createTransactionWithSigners,
  fromBase64,
  getEthereumAddress,
  getEthereumSignerAddress,
  getInjectiveAddress,
  getInjectiveSignerAddress,
  getStdFee,
  toBase64,
} from '../src/index.js';

type TxOutput = Record<
  'bodyBytes' | 'authInfoBytes' | 'signBytes' | 'signHashedBytes' | 'signDocAccountNumber' | 'signDocChainId',
  string
>;
interface Fixtures {
  source: Record<string, string>;
  keys: {
    publicKey: string;
    bech32: string;
    address: string;
    hex: string;
    signatures: { message: string; signature: string }[];
  }[];
  mnemonic: { bech32: string; publicKey: string };
  txs: { name: string; case: string; kind: string; output: TxOutput }[];
  withSigners: TxOutput;
  messages: Record<
    string,
    { toWeb3: unknown; toWeb3Gw: unknown; toAmino: unknown; toBinary: string; plainBinary: string }[]
  >;
  addresses: {
    eth: string;
    inj: string;
    back: string;
    signerFromEth: string;
    signerFromInj: string;
    ethSignerFromInj: string;
  }[];
  base64: { input: object; encoded: string; decoded: unknown }[];
}
interface Cases {
  keys: { seed: string; prefix: string }[];
  signMessages: string[];
  mnemonic: string;
  chainId: string;
  contract: string;
  messageSets: Record<string, { msg: object; funds?: { denom: string; amount: string }[] }[]>;
  txCases: {
    name: string;
    set: string;
    sequence: number;
    accountNumber: number;
    memo: string;
    fee?: { amount: { denom: string; amount: string }[]; gas: string };
    timeoutHeight?: number;
  }[];
  withSigners: {
    set: string;
    memo: string;
    timeoutHeight: number;
    gas: number;
    signers: { key: number; accountNumber: number; sequence: number }[];
    feePayerKey: number;
  };
  ethAddresses: string[];
  base64: object[];
}

// Inputs shared with scripts/capture-fixtures.mjs; each fixture is its output for one upstream release.
const cases: Cases = rawCases;
const FIXTURES: Fixtures[] = [raw11814, raw1217];

const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString('hex');
const privateKeys = cases.keys.map(({ seed, prefix }) =>
  PrivateKey.fromPrivateKey(prefix + createHash('sha256').update(seed).digest('hex')),
);
const keyAt = (index: number) => {
  const key = privateKeys[index];
  if (!key) throw new Error(`missing key ${index}`);
  return key;
};
const KINDS = { MsgExecuteContract, MsgExecuteContractCompat } as const;
const isKind = (name: string): name is keyof typeof KINDS => name in KINDS;

const txOutput = (result: ReturnType<typeof createTransaction>) => ({
  bodyBytes: hex(result.bodyBytes),
  authInfoBytes: hex(result.authInfoBytes),
  signBytes: hex(result.signBytes),
  signHashedBytes: hex(result.signHashedBytes),
  signDocAccountNumber: result.signDoc.accountNumber.toString(),
  signDocChainId: result.signDoc.chainId,
});

describe.each(
  FIXTURES.map(fixtures => ({ fixtures, version: fixtures.source['@injectivelabs/sdk-ts'] })),
)('parity with @injectivelabs/sdk-ts@$version', ({ fixtures }) => {
  const sender = fixtures.keys[0]?.bech32 ?? '';
  const params = (set: string) => {
    const messageSet = cases.messageSets[set];
    if (!messageSet) throw new Error(`unknown message set ${set}`);
    return messageSet.map(p => ({ ...structuredClone(p), contractAddress: cases.contract, sender }));
  };
  const buildMsgs = (set: string, kind: keyof typeof KINDS) => params(set).map(p => KINDS[kind].fromJSON(p));

  it('derives keys, addresses and signatures identically', () => {
    expect(fixtures.keys).toHaveLength(privateKeys.length);
    for (const [index, key] of fixtures.keys.entries()) {
      const pk = keyAt(index);
      expect(pk.toPublicKey().toBase64()).toBe(key.publicKey);
      expect(pk.toBech32()).toBe(key.bech32);
      expect(pk.toAddress().toBech32()).toBe(key.address);
      expect(pk.toAddress().toHex()).toBe(key.hex);
      for (const { message, signature } of key.signatures) {
        expect(hex(pk.sign(Buffer.from(message, 'hex')))).toBe(signature);
      }
    }
  });

  it('derives the same key from a mnemonic', () => {
    const pk = PrivateKey.fromMnemonic(cases.mnemonic);
    expect(pk.toBech32()).toBe(fixtures.mnemonic.bech32);
    expect(pk.toPublicKey().toBase64()).toBe(fixtures.mnemonic.publicKey);
  });

  it.each(fixtures.txs)('builds byte-identical transactions: $name', ({ case: caseName, kind, output }) => {
    const c = cases.txCases.find(t => t.name === caseName);
    if (!c || !isKind(kind)) throw new Error(`unknown case ${caseName}/${kind}`);
    const result = createTransaction({
      message: buildMsgs(c.set, kind),
      memo: c.memo,
      pubKey: fixtures.keys[0]?.publicKey ?? '',
      sequence: c.sequence,
      accountNumber: c.accountNumber,
      chainId: cases.chainId,
      ...(c.fee && { fee: c.fee }),
      ...(c.timeoutHeight && { timeoutHeight: c.timeoutHeight }),
    });
    expect(txOutput(result)).toEqual(output);
  });

  it('builds byte-identical fee-delegated transactions with two signers', () => {
    const ws = cases.withSigners;
    const result = createTransactionWithSigners({
      chainId: cases.chainId,
      memo: ws.memo,
      message: buildMsgs(ws.set, 'MsgExecuteContractCompat'),
      timeoutHeight: ws.timeoutHeight,
      signers: ws.signers.map(({ key, accountNumber, sequence }) => ({
        pubKey: keyAt(key).toPublicKey().toBase64(),
        accountNumber,
        sequence,
      })),
      fee: getStdFee({ gas: ws.gas, payer: keyAt(ws.feePayerKey).toBech32() }),
    });
    expect(txOutput(result)).toEqual(fixtures.withSigners);
  });

  it('serializes messages identically for the Web3Gateway and on the wire', () => {
    for (const [set, outputs] of Object.entries(fixtures.messages)) {
      const msgs = buildMsgs(set, 'MsgExecuteContractCompat');
      outputs.forEach((expected, i) => {
        const msg = msgs[i];
        if (!msg) throw new Error('missing message');
        expect(msg.toWeb3()).toEqual(expected.toWeb3);
        expect(msg.toWeb3Gw()).toEqual(expected.toWeb3Gw);
        expect(msg.toAmino()).toEqual(expected.toAmino);
        expect(hex(msg.toBinary())).toBe(expected.toBinary);
      });
      const [first] = params(set);
      if (!first) throw new Error('missing message');
      expect(hex(MsgExecuteContract.fromJSON(first).toBinary())).toBe(outputs[0]?.plainBinary);
    }
  });

  it('converts addresses identically', () => {
    for (const a of fixtures.addresses) {
      expect(getInjectiveAddress(a.eth)).toBe(a.inj);
      expect(getEthereumAddress(a.inj)).toBe(a.back);
      expect(getInjectiveSignerAddress(a.eth)).toBe(a.signerFromEth);
      expect(getInjectiveSignerAddress(a.inj)).toBe(a.signerFromInj);
      expect(getEthereumSignerAddress(a.inj)).toBe(a.ethSignerFromInj);
    }
  });

  it('encodes and decodes base64 JSON identically', () => {
    for (const { input, encoded, decoded } of fixtures.base64) {
      expect(toBase64(input)).toBe(encoded);
      expect(fromBase64(encoded)).toEqual(decoded);
    }
  });
});
