// Captures parity fixtures from upstream @injectivelabs packages installed in a directory outside the repo:
//   cd /tmp/up && npm i @injectivelabs/sdk-ts@<v> @injectivelabs/utils@<v> && node capture-fixtures.mjs /tmp/up
// Inputs come from test/fixtures/cases.json; output defaults to test/fixtures/upstream-<sdk-ts version>.json.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const upstreamDir = process.argv[2];
if (!upstreamDir) throw new Error('usage: node capture-fixtures.mjs <dir with upstream packages> [out.json]');
const fixturesDir = join(dirname(fileURLToPath(import.meta.url)), '../test/fixtures');
const cases = JSON.parse(readFileSync(join(fixturesDir, 'cases.json'), 'utf8'));

const upstreamRequire = createRequire(join(resolve(upstreamDir), 'package.json'));
const versionOf = name =>
  JSON.parse(readFileSync(join(resolve(upstreamDir), 'node_modules', name, 'package.json'), 'utf8')).version;
const {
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
} = upstreamRequire('@injectivelabs/sdk-ts');
const { getStdFee } = upstreamRequire('@injectivelabs/utils');

const hex = bytes => Buffer.from(bytes).toString('hex');
const keyFromSeed = ({ seed, prefix }) =>
  PrivateKey.fromPrivateKey(prefix + createHash('sha256').update(seed).digest('hex'));

const privateKeys = cases.keys.map(keyFromSeed);
const sender = privateKeys[0].toBech32();
const KINDS = { MsgExecuteContract, MsgExecuteContractCompat };
const params = set => cases.messageSets[set].map(p => ({ ...p, contractAddress: cases.contract, sender }));
const buildMsgs = (set, kind) => params(set).map(p => KINDS[kind].fromJSON(p));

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

const keys = privateKeys.map(pk => ({
  publicKey: pk.toPublicKey().toBase64(),
  bech32: pk.toBech32(),
  address: pk.toAddress().toBech32(),
  hex: pk.toAddress().toHex(),
  signatures: cases.signMessages.map(m => ({ message: m, signature: hex(pk.sign(Buffer.from(m, 'hex'))) })),
}));

const mnemonic = PrivateKey.fromMnemonic(cases.mnemonic);

const txs = [];
for (const c of cases.txCases) {
  for (const kind of Object.keys(KINDS)) {
    const result = createTransaction({
      message: buildMsgs(c.set, kind),
      memo: c.memo,
      pubKey: keys[0].publicKey,
      sequence: c.sequence,
      accountNumber: c.accountNumber,
      chainId: cases.chainId,
      ...(c.fee && { fee: c.fee }),
      ...(c.timeoutHeight && { timeoutHeight: c.timeoutHeight }),
    });
    txs.push({ name: `${c.name}/${kind}`, case: c.name, kind, output: txOutput(result) });
  }
}

const ws = cases.withSigners;
const withSigners = createTransactionWithSigners({
  chainId: cases.chainId,
  memo: ws.memo,
  message: buildMsgs(ws.set, 'MsgExecuteContractCompat'),
  timeoutHeight: ws.timeoutHeight,
  signers: ws.signers.map(s => ({
    pubKey: keys[s.key].publicKey,
    accountNumber: s.accountNumber,
    sequence: s.sequence,
  })),
  fee: getStdFee({ gas: ws.gas, payer: keys[ws.feePayerKey].bech32 }),
});

const messages = Object.fromEntries(
  Object.keys(cases.messageSets).map(set => [
    set,
    buildMsgs(set, 'MsgExecuteContractCompat').map(m => ({
      toWeb3: m.toWeb3(),
      toWeb3Gw: m.toWeb3Gw(),
      toAmino: m.toAmino(),
      toEip712: m.toEip712(),
      toEip712V2: m.toEip712V2(),
      toBinary: hex(m.toBinary()),
      plainBinary: hex(MsgExecuteContract.fromJSON(params(set)[0]).toBinary()),
    })),
  ]),
);

const addresses = cases.ethAddresses.map(eth => {
  const inj = getInjectiveAddress(eth);
  return {
    eth,
    inj,
    back: getEthereumAddress(inj),
    signerFromEth: getInjectiveSignerAddress(eth),
    signerFromInj: getInjectiveSignerAddress(inj),
    ethSignerFromInj: getEthereumSignerAddress(inj),
  };
});

const base64 = cases.base64.map(obj => {
  const encoded = toBase64(obj);
  return { input: obj, encoded, decoded: fromBase64(encoded) };
});

const version = versionOf('@injectivelabs/sdk-ts');
const out = {
  source: { '@injectivelabs/sdk-ts': version, '@injectivelabs/utils': versionOf('@injectivelabs/utils') },
  keys,
  mnemonic: { bech32: mnemonic.toBech32(), publicKey: mnemonic.toPublicKey().toBase64() },
  txs,
  withSigners: txOutput(withSigners),
  messages,
  addresses,
  base64,
};

writeFileSync(process.argv[3] ?? join(fixturesDir, `upstream-${version}.json`), `${JSON.stringify(out, null, 2)}\n`);
