#!/usr/bin/env node
/**
 * Captures byte-level fixtures from an upstream `@stellar/stellar-sdk` install, for the parity test.
 *
 * Runs in a throwaway install, never as a workspace dependency:
 *   mkdir /tmp/stellar-15 && cd /tmp/stellar-15 && npm i @stellar/stellar-sdk@15.1.0
 *   STELLAR_SDK=/tmp/stellar-15/node_modules/@stellar/stellar-sdk \
 *     node packages/stellar-sdk/scripts/capture-fixtures.cjs > packages/stellar-sdk/test/fixtures/stellar-sdk-15.1.0.json
 *
 * Every input is fixed (seeds, sequences, time bounds), so a re-run produces the same file.
 */
const sdkPath = process.env.STELLAR_SDK;
if (!sdkPath) throw new Error('set STELLAR_SDK to the path of an @stellar/stellar-sdk install');
const S = require(sdkPath);
const { version } = require(`${sdkPath}/package.json`);
const {
  Account,
  Address,
  Asset,
  Contract,
  FeeBumpTransaction,
  Keypair,
  MuxedAccount,
  Networks,
  Operation,
  SorobanDataBuilder,
  StrKey,
  TimeoutInfinite,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToBigInt,
  xdr,
} = S;

const PUBLIC = Networks.PUBLIC;
const ASSET_MANAGER = 'CCGF33A4CO6D3BXFEKPXVCFCZBK76I3AQOZK6KIKRPAWAZR3632WHCJ3';
const CONNECTION = 'CDFQDDPUPAM3XPGORHDOEFRNLMKOH3N3X6XTXNLSXJQXIU3RVCM3OPEP';
const USDC_CONTRACT = 'CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75';
const USDC_ISSUER = 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN';
const SODA_ISSUER = 'GDYUTHY75A7WUZJQDPOP66FB32BOYGZRXHWTWO4Q6LQTANT5X3V5HNFA';
const FIXED_TIMEBOUNDS = { minTime: 0, maxTime: 1_900_000_000 };

const seed = n => Buffer.alloc(32, n);
const user = Keypair.fromRawEd25519Seed(seed(1));
const sponsor = Keypair.fromRawEd25519Seed(seed(2));
const feePayer = Keypair.fromRawEd25519Seed(seed(3));
const newAccount = Keypair.fromRawEd25519Seed(seed(4));
const hex = b => Buffer.from(b).toString('hex');

/** Inputs for each invoke case; the parity test rebuilds the same operations from these. */
const invokeCases = [
  {
    name: 'deposit',
    contract: ASSET_MANAGER,
    method: 'transfer',
    args: [
      { kind: 'address', value: user.publicKey() },
      { kind: 'address', value: USDC_CONTRACT },
      { kind: 'u128', value: '123456789012345678901234567890' },
      { kind: 'bytes', value: '0x1111111111111111111111111111111111111111' },
      { kind: 'bytes', value: '0x' },
    ],
  },
  {
    name: 'sendMessage',
    contract: CONNECTION,
    method: 'send_message',
    args: [
      { kind: 'address', value: user.publicKey() },
      { kind: 'u128', value: '146' },
      { kind: 'bytes', value: '0x2222222222222222222222222222222222222222' },
      { kind: 'bytes', value: '0xdeadbeef00ff' },
    ],
  },
  {
    name: 'getTokenBalance',
    contract: ASSET_MANAGER,
    method: 'get_token_balance',
    args: [{ kind: 'nativeAddress', value: user.publicKey() }],
  },
  {
    name: 'contractBalanceOfContract',
    contract: USDC_CONTRACT,
    method: 'balance',
    args: [{ kind: 'nativeAddress', value: ASSET_MANAGER }],
  },
];

function toScVal(arg) {
  switch (arg.kind) {
    case 'address':
      return nativeToScVal(Address.fromString(arg.value), { type: 'address' });
    case 'nativeAddress':
      return nativeToScVal(arg.value, { type: 'address' });
    case 'u128':
      return nativeToScVal(BigInt(arg.value), { type: 'u128' });
    case 'bytes':
      return nativeToScVal(Buffer.from(arg.value.slice(2), 'hex'), { type: 'bytes' });
    default:
      throw new Error(`unknown arg kind ${arg.kind}`);
  }
}

function invokeOperation(c) {
  return new Contract(c.contract).call(c.method, ...c.args.map(toScVal));
}

function txFixture(tx) {
  return { envelopeXdr: tx.toXDR(), hash: hex(tx.hash()) };
}

function signed(tx, ...keys) {
  for (const k of keys) tx.sign(k);
  return tx;
}

/** A recorded-style simulation: footprint, resources, auth and a return value, as Soroban RPC returns them. */
function rawSimulation(operation, minResourceFee) {
  const invokeArgs = operation.body().invokeHostFunctionOp().hostFunction().invokeContract();
  const contractKey = xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract: invokeArgs.contractAddress(),
      key: xdr.ScVal.scvLedgerKeyContractInstance(),
      durability: xdr.ContractDataDurability.persistent(),
    }),
  );
  const balanceKey = xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract: invokeArgs.contractAddress(),
      key: xdr.ScVal.scvVec([xdr.ScVal.scvSymbol('Balance'), Address.fromString(user.publicKey()).toScVal()]),
      durability: xdr.ContractDataDurability.persistent(),
    }),
  );
  const transactionData = new SorobanDataBuilder()
    .setReadOnly([contractKey])
    .setReadWrite([balanceKey])
    .setResources(1_234_567, 4_096, 512)
    .setResourceFee(98_765)
    .build();
  const auth = new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
    rootInvocation: new xdr.SorobanAuthorizedInvocation({
      function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(invokeArgs),
      subInvocations: [],
    }),
  });
  return {
    latestLedger: 55_000_000,
    minResourceFee: String(minResourceFee),
    transactionData: transactionData.toXDR('base64'),
    results: [{ auth: [auth.toXDR('base64')], xdr: xdr.ScVal.scvU32(7).toXDR('base64') }],
    events: [],
  };
}

function build(source, fee, ops, opts = {}) {
  const b = new TransactionBuilder(source, { fee, networkPassphrase: PUBLIC, timebounds: FIXED_TIMEBOUNDS, ...opts });
  for (const op of ops) b.addOperation(op);
  return b.build();
}

const out = {
  upstream: '@stellar/stellar-sdk',
  version,
  keys: {},
  invokes: {},
  transactions: {},
  scvals: {},
  addresses: {},
};

out.keys = {
  user: { publicKey: user.publicKey() },
  sponsor: { publicKey: sponsor.publicKey() },
  feePayer: { publicKey: feePayer.publicKey() },
  newAccount: { publicKey: newAccount.publicKey() },
};

for (const c of invokeCases) {
  const op = invokeOperation(c);
  const tx = build(new Account(user.publicKey(), '1000'), '100', [op]);
  const infinite = new TransactionBuilder(new Account(user.publicKey(), '1000'), {
    fee: '100',
    networkPassphrase: PUBLIC,
  })
    .addOperation(op)
    .setTimeout(TimeoutInfinite)
    .build();
  const sim = rawSimulation(op, 50_000);
  const assembled = rpc.assembleTransaction(tx, rpc.parseRawSimulation(sim)).build();
  out.invokes[c.name] = {
    input: c,
    operationXdr: op.toXDR('base64'),
    unsigned: txFixture(tx),
    timeoutInfinite: txFixture(infinite),
    simulation: sim,
    assembled: txFixture(assembled),
    assembledSigned: txFixture(signed(rpc.assembleTransaction(tx, rpc.parseRawSimulation(sim)).build(), user)),
  };
}

{
  const sim = rawSimulation(invokeOperation(invokeCases[0]), 1);
  const transactionData = new SorobanDataBuilder(sim.transactionData).build();
  const tx = new TransactionBuilder(new Account(user.publicKey(), '2000'), {
    fee: '30101',
    timebounds: FIXED_TIMEBOUNDS,
  })
    .setNetworkPassphrase(PUBLIC)
    .setSorobanData(transactionData)
    .addOperation(Operation.restoreFootprint({}))
    .build();
  out.transactions.restoreFootprint = {
    transactionData: sim.transactionData,
    sequence: '2000',
    fee: '30101',
    ...txFixture(signed(tx, user)),
  };
}

{
  const tx = build(new Account(user.publicKey(), '3000'), '100', [
    Operation.changeTrust({ asset: new Asset('USDC', USDC_ISSUER) }),
    Operation.changeTrust({ asset: new Asset('sodaETH', SODA_ISSUER) }),
  ]);
  out.transactions.changeTrust = { sequence: '3000', ...txFixture(signed(tx, user)) };
}

{
  const tx = build(new Account(sponsor.publicKey(), '4000'), '200', [
    Operation.beginSponsoringFutureReserves({ sponsoredId: newAccount.publicKey() }),
    Operation.createAccount({ destination: newAccount.publicKey(), startingBalance: '0' }),
    Operation.endSponsoringFutureReserves({ source: newAccount.publicKey() }),
  ]);
  const unsignedHash = hex(tx.hash());
  signed(tx, newAccount);
  out.transactions.sponsoredCreate = {
    sequence: '4000',
    fee: '200',
    unsignedHash,
    newAccountSignature: hex(tx.signatures[0].signature()),
    newAccountVerifies: newAccount.verify(tx.hash(), tx.signatures[0].signature()),
    ...txFixture(tx),
  };
}

{
  const inner = signed(build(new Account(user.publicKey(), '5000'), '100', [invokeOperation(invokeCases[1])]), user);
  const bump = TransactionBuilder.buildFeeBumpTransaction(feePayer, '500', inner, PUBLIC);
  signed(bump, feePayer);
  const parsed = TransactionBuilder.fromXDR(bump.toXDR(), PUBLIC);
  out.transactions.feeBump = {
    innerEnvelopeXdr: inner.toXDR(),
    isFeeBump: parsed instanceof FeeBumpTransaction,
    innerHash: hex(parsed.innerTransaction.hash()),
    ...txFixture(bump),
  };
}

out.scvals = {
  u128: nativeToScVal(340282366920938463463374607431768211455n, { type: 'u128' }).toXDR('base64'),
  i128Negative: nativeToScVal(-170141183460469231731687303715884105728n, { type: 'i128' }).toXDR('base64'),
  u32: xdr.ScVal.scvU32(7).toXDR('base64'),
  bytes: nativeToScVal(Buffer.from('00ff10', 'hex'), { type: 'bytes' }).toXDR('base64'),
  scValToBigInt: {
    u128: scValToBigInt(nativeToScVal(340282366920938463463374607431768211455n, { type: 'u128' })).toString(),
    i128Negative: scValToBigInt(nativeToScVal(-5n, { type: 'i128' })).toString(),
    u64: scValToBigInt(xdr.ScVal.scvU64(new xdr.Uint64(18446744073709551615n))).toString(),
  },
};

const muxed = new MuxedAccount(new Account(user.publicKey(), '0'), '42').accountId();
out.addresses = {
  accountScValHex: Address.fromString(user.publicKey()).toScVal().toXDR('hex'),
  contractScValHex: Address.fromString(ASSET_MANAGER).toScVal().toXDR('hex'),
  muxed,
  muxedBase: MuxedAccount.fromAddress(muxed, '0').baseAccount().accountId(),
  isValidContract: {
    [ASSET_MANAGER]: StrKey.isValidContract(ASSET_MANAGER),
    [user.publicKey()]: StrKey.isValidContract(user.publicKey()),
  },
  isValidMed25519: {
    [muxed]: StrKey.isValidMed25519PublicKey(muxed),
    [user.publicKey()]: StrKey.isValidMed25519PublicKey(user.publicKey()),
  },
  assetContractIds: {
    native: Asset.native().contractId(PUBLIC),
    USDC: new Asset('USDC', USDC_ISSUER).contractId(PUBLIC),
  },
  invalidPublicKeyRejected: (() => {
    try {
      Keypair.fromPublicKey(ASSET_MANAGER);
      return false;
    } catch {
      return true;
    }
  })(),
};

const message = Buffer.from('sodax parity', 'utf8');
const sig = user.sign(message);
out.signatures = {
  message: hex(message),
  signature: hex(sig),
  verify: S.verify(message, sig, user.rawPublicKey()),
  verifyTampered: S.verify(Buffer.from('sodax parit!', 'utf8'), sig, user.rawPublicKey()),
};

process.stdout.write(`${JSON.stringify(out, null, 2)}\n`);
