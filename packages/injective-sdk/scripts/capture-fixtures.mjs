// Captures signing fixtures from the upstream @injectivelabs packages that SODAX used before vendoring.
// Not a workspace script: run it from a throwaway directory where the upstream packages are installed, e.g.
//   npm i @injectivelabs/sdk-ts@1.18.14 @injectivelabs/utils@1.18.14 && node capture-fixtures.mjs out.json
import { writeFileSync } from 'node:fs';
import {
  MsgExecuteContract,
  MsgExecuteContractCompat,
  PrivateKey,
  createTransaction,
  createTransactionWithSigners,
  getEthereumAddress,
  getInjectiveAddress,
  getInjectiveSignerAddress,
  getEthereumSignerAddress,
  toBase64,
  fromBase64,
} from '@injectivelabs/sdk-ts';
import { getStdFee } from '@injectivelabs/utils';

const hex = bytes => Buffer.from(bytes).toString('hex');

// Well-known public development keys (Hardhat defaults); they hold nothing.
const PRIVATE_KEYS = [
  '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80',
  '59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d',
];
const MNEMONIC = 'test test test test test test test test test test test junk';

const SENDER_KEY = PrivateKey.fromPrivateKey(PRIVATE_KEYS[0]);
const SENDER = SENDER_KEY.toBech32();
const CONTRACT = 'inj1xs53lc8kfm5mjqmcl7jqlwrvl2wjmqp0t36pwx';

const MESSAGE_SETS = {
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

const TX_CASES = [
  { name: 'defaultFee', set: 'transferWithFunds', sequence: 0, accountNumber: 0, memo: '' },
  {
    name: 'customFeeMemo',
    set: 'sendMessageNoFunds',
    sequence: 17,
    accountNumber: 123456,
    memo: 'sodax',
    fee: { amount: [{ denom: 'inj', amount: '320000000000000' }], gas: '200000' },
  },
  {
    name: 'multiTimeout',
    set: 'multiMessage',
    sequence: 4294967296,
    accountNumber: 99,
    memo: 'm',
    timeoutHeight: 123456789,
  },
];

function buildMsgs(set, Cls) {
  return MESSAGE_SETS[set].map(params => Cls.fromJSON(params));
}

function txOutput(result) {
  return {
    bodyBytes: hex(result.bodyBytes),
    authInfoBytes: hex(result.authInfoBytes),
    signBytes: hex(result.signBytes),
    signHashedBytes: hex(result.signHashedBytes),
    signDocAccountNumber: result.signDoc.accountNumber.toString(),
    signDocChainId: result.signDoc.chainId,
  };
}

const keys = PRIVATE_KEYS.map(key => {
  const pk = PrivateKey.fromPrivateKey(key);
  return {
    publicKey: pk.toPublicKey().toBase64(),
    bech32: pk.toBech32(),
    address: pk.toAddress().toBech32(),
    hex: pk.toAddress().toHex(),
    signatures: ['', '00', 'deadbeef', hex(Buffer.from('sodax'))].map(m => ({
      message: m,
      signature: hex(pk.sign(Buffer.from(m, 'hex'))),
    })),
  };
});

const mnemonic = PrivateKey.fromMnemonic(MNEMONIC);

const txs = [];
for (const c of TX_CASES) {
  for (const [kind, Cls] of [
    ['MsgExecuteContract', MsgExecuteContract],
    ['MsgExecuteContractCompat', MsgExecuteContractCompat],
  ]) {
    const message = buildMsgs(c.set, Cls);
    const base = {
      message,
      memo: c.memo,
      pubKey: keys[0].publicKey,
      sequence: c.sequence,
      accountNumber: c.accountNumber,
      chainId: 'injective-1',
      ...(c.fee && { fee: c.fee }),
      ...(c.timeoutHeight && { timeoutHeight: c.timeoutHeight }),
    };
    txs.push({ name: `${c.name}/${kind}`, case: c.name, kind, output: txOutput(createTransaction(base)) });
  }
}

const feePayerKey = PrivateKey.fromPrivateKey(PRIVATE_KEYS[1]);
const withSigners = createTransactionWithSigners({
  chainId: 'injective-1',
  memo: 'fee delegation',
  message: buildMsgs('transferWithFunds', MsgExecuteContractCompat),
  timeoutHeight: 98765,
  signers: [
    { pubKey: keys[0].publicKey, accountNumber: 11, sequence: 3 },
    { pubKey: feePayerKey.toPublicKey().toBase64(), accountNumber: 22, sequence: 9 },
  ],
  fee: getStdFee({ gas: 400000, payer: feePayerKey.toBech32() }),
});

const messages = Object.fromEntries(
  Object.keys(MESSAGE_SETS).map(set => [
    set,
    buildMsgs(set, MsgExecuteContractCompat).map(m => ({
      toWeb3: m.toWeb3(),
      toWeb3Gw: m.toWeb3Gw(),
      toAmino: m.toAmino(),
      toEip712: m.toEip712(),
      toEip712V2: m.toEip712V2(),
      toBinary: hex(m.toBinary()),
      plainBinary: hex(MsgExecuteContract.fromJSON(MESSAGE_SETS[set][0]).toBinary()),
    })),
  ]),
);

const addresses = ['0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266', '0x70997970C51812dc3A010C7d01b50e0d17dc79C8'].map(
  eth => {
    const inj = getInjectiveAddress(eth);
    return {
      eth,
      inj,
      back: getEthereumAddress(inj),
      signerFromEth: getInjectiveSignerAddress(eth),
      signerFromInj: getInjectiveSignerAddress(inj),
      ethSignerFromInj: getEthereumSignerAddress(inj),
    };
  },
);

const base64 = [{ get_balance: { denom: 'inj' } }, { get_state: {} }, { a: [1, 'x', null] }].map(obj => {
  const encoded = toBase64(obj);
  return { input: obj, encoded, decoded: fromBase64(encoded) };
});

const out = {
  source: '@injectivelabs/sdk-ts@1.18.14',
  keys,
  mnemonic: { phrase: MNEMONIC, bech32: mnemonic.toBech32(), publicKey: mnemonic.toPublicKey().toBase64() },
  txs,
  withSigners: txOutput(withSigners),
  messages,
  addresses,
  base64,
};

writeFileSync(process.argv[2] ?? 'injective-fixtures.json', `${JSON.stringify(out, null, 2)}\n`);
