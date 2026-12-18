import { describe, expect, it } from 'vitest';
import rawFixtures from './fixtures/upstream-1.18.14.json' with { type: 'json' };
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
import type { ExecuteContractParams } from '../src/sdk-ts/core/modules/wasm/msgs/shared.js';

type TxOutput = Record<
  'bodyBytes' | 'authInfoBytes' | 'signBytes' | 'signHashedBytes' | 'signDocAccountNumber' | 'signDocChainId',
  string
>;
interface Fixtures {
  keys: {
    publicKey: string;
    bech32: string;
    address: string;
    hex: string;
    signatures: { message: string; signature: string }[];
  }[];
  mnemonic: { phrase: string; bech32: string; publicKey: string };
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
const fixtures: Fixtures = rawFixtures;

// Inputs mirror scripts/capture-fixtures.mjs, which produced the fixtures from @injectivelabs/sdk-ts@1.18.14.
const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString('hex');
// Well-known public development keys (Hardhat defaults); they hold nothing. Same order as `fixtures.keys`.
const PRIVATE_KEYS = [
  '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80',
  '59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d',
];
const SENDER = 'inj17w0adeg64ky0daxwd2ugyuneellmjgnxf5vkec';
const CONTRACT = 'inj1xs53lc8kfm5mjqmcl7jqlwrvl2wjmqp0t36pwx';

const MESSAGE_SETS: Record<'transferWithFunds' | 'sendMessageNoFunds' | 'multiMessage', ExecuteContractParams[]> = {
  transferWithFunds: [
    {
      contractAddress: CONTRACT,
      sender: SENDER,
      msg: { transfer: { token: 'inj', to: [1, 2, 3], amount: '1000000000000000000', data: [] } },
      funds: [{ denom: 'inj', amount: '1000000000000000000' }],
    },
  ],
  sendMessageNoFunds: [
    {
      contractAddress: CONTRACT,
      sender: SENDER,
      msg: { send_message: { dst_chain_id: 146, dst_address: [9, 8, 7], payload: [0, 255, 16] } },
    },
  ],
  multiMessage: [
    {
      contractAddress: CONTRACT,
      sender: SENDER,
      msg: { a: { nested: { list: [1, 'two', true, null] } } },
      funds: [
        { denom: 'peggy0xdAC17F958D2ee523a2206206994597C13D831ec7', amount: '5' },
        { denom: 'inj', amount: '7' },
      ],
    },
    { contractAddress: CONTRACT, sender: SENDER, msg: { unicode: 'héllo ✓' } },
  ],
};
type SetName = keyof typeof MESSAGE_SETS;

const TX_CASES: Record<
  string,
  {
    set: SetName;
    sequence: number;
    accountNumber: number;
    memo: string;
    fee?: { amount: { denom: string; amount: string }[]; gas: string };
    timeoutHeight?: number;
  }
> = {
  defaultFee: { set: 'transferWithFunds', sequence: 0, accountNumber: 0, memo: '' },
  customFeeMemo: {
    set: 'sendMessageNoFunds',
    sequence: 17,
    accountNumber: 123456,
    memo: 'sodax',
    fee: { amount: [{ denom: 'inj', amount: '320000000000000' }], gas: '200000' },
  },
  multiTimeout: { set: 'multiMessage', sequence: 4294967296, accountNumber: 99, memo: 'm', timeoutHeight: 123456789 },
};

const KINDS = { MsgExecuteContract, MsgExecuteContractCompat } as const;
const buildMsgs = (set: SetName, kind: keyof typeof KINDS) =>
  MESSAGE_SETS[set].map(params => KINDS[kind].fromJSON(structuredClone(params)));
const isSetName = (name: string): name is SetName => name in MESSAGE_SETS;
const isKind = (name: string): name is keyof typeof KINDS => name in KINDS;

const txOutput = (result: ReturnType<typeof createTransaction>) => ({
  bodyBytes: hex(result.bodyBytes),
  authInfoBytes: hex(result.authInfoBytes),
  signBytes: hex(result.signBytes),
  signHashedBytes: hex(result.signHashedBytes),
  signDocAccountNumber: result.signDoc.accountNumber.toString(),
  signDocChainId: result.signDoc.chainId,
});

describe('parity with @injectivelabs/sdk-ts', () => {
  it('derives keys, addresses and signatures identically', () => {
    expect(fixtures.keys).toHaveLength(PRIVATE_KEYS.length);
    for (const [index, key] of fixtures.keys.entries()) {
      const pk = PrivateKey.fromPrivateKey(PRIVATE_KEYS[index] ?? '');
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
    const pk = PrivateKey.fromMnemonic(fixtures.mnemonic.phrase);
    expect(pk.toBech32()).toBe(fixtures.mnemonic.bech32);
    expect(pk.toPublicKey().toBase64()).toBe(fixtures.mnemonic.publicKey);
  });

  it.each(fixtures.txs)('builds byte-identical transactions: $name', ({ case: caseName, kind, output }) => {
    const c = TX_CASES[caseName];
    if (!c || !isKind(kind)) throw new Error(`unknown case ${caseName}/${kind}`);
    const result = createTransaction({
      message: buildMsgs(c.set, kind),
      memo: c.memo,
      pubKey: fixtures.keys[0]?.publicKey ?? '',
      sequence: c.sequence,
      accountNumber: c.accountNumber,
      chainId: 'injective-1',
      ...(c.fee && { fee: c.fee }),
      ...(c.timeoutHeight && { timeoutHeight: c.timeoutHeight }),
    });
    expect(txOutput(result)).toEqual(output);
  });

  it('builds byte-identical fee-delegated transactions with two signers', () => {
    const feePayer = PrivateKey.fromPrivateKey(PRIVATE_KEYS[1] ?? '');
    const result = createTransactionWithSigners({
      chainId: 'injective-1',
      memo: 'fee delegation',
      message: buildMsgs('transferWithFunds', 'MsgExecuteContractCompat'),
      timeoutHeight: 98765,
      signers: [
        { pubKey: fixtures.keys[0]?.publicKey ?? '', accountNumber: 11, sequence: 3 },
        { pubKey: feePayer.toPublicKey().toBase64(), accountNumber: 22, sequence: 9 },
      ],
      fee: getStdFee({ gas: 400000, payer: feePayer.toBech32() }),
    });
    expect(txOutput(result)).toEqual(fixtures.withSigners);
  });

  it('serializes messages identically for the Web3Gateway and on the wire', () => {
    for (const [set, outputs] of Object.entries(fixtures.messages)) {
      if (!isSetName(set)) throw new Error(`unknown set ${set}`);
      const msgs = buildMsgs(set, 'MsgExecuteContractCompat');
      outputs.forEach((expected, i) => {
        const msg = msgs[i];
        if (!msg) throw new Error('missing message');
        expect(msg.toWeb3()).toEqual(expected.toWeb3);
        expect(msg.toWeb3Gw()).toEqual(expected.toWeb3Gw);
        expect(msg.toAmino()).toEqual(expected.toAmino);
        expect(hex(msg.toBinary())).toBe(expected.toBinary);
      });
      const [first] = MESSAGE_SETS[set];
      if (!first) throw new Error('missing message');
      expect(hex(MsgExecuteContract.fromJSON(structuredClone(first)).toBinary())).toBe(outputs[0]?.plainBinary);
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
