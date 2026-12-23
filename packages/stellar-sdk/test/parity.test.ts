/**
 * Byte parity with upstream `@stellar/stellar-sdk` 15.1.0, the release SODAX used before this package.
 * Fixtures come from `scripts/capture-fixtures.cjs`; each case rebuilds the same transaction here and
 * compares envelope XDR and hash.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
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
  type Transaction,
  TransactionBuilder,
  nativeToScVal,
  scValToBigInt,
  verify,
} from '../src/index.js';
import * as rpc from '../src/rpc.js';
import * as xdr from '../src/xdr.js';

type Arg = { kind: 'address' | 'nativeAddress' | 'u128' | 'bytes'; value: string };
type InvokeCase = { name: string; contract: string; method: string; args: Arg[] };
type TxFixture = { envelopeXdr: string; hash: string };

const fixtures = JSON.parse(readFileSync(new URL('./fixtures/stellar-sdk-15.1.0.json', import.meta.url), 'utf8'));
const PUBLIC = Networks.PUBLIC;
const FIXED_TIMEBOUNDS = { minTime: 0, maxTime: 1_900_000_000 };
const USDC_ISSUER = 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN';
const SODA_ISSUER = 'GDYUTHY75A7WUZJQDPOP66FB32BOYGZRXHWTWO4Q6LQTANT5X3V5HNFA';
const ASSET_MANAGER = 'CCGF33A4CO6D3BXFEKPXVCFCZBK76I3AQOZK6KIKRPAWAZR3632WHCJ3';

const keypair = (n: number) => Keypair.fromRawEd25519Seed(new Uint8Array(32).fill(n));
const user = keypair(1);
const sponsor = keypair(2);
const feePayer = keypair(3);
const newAccount = keypair(4);
const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString('hex');
const fromHex = (value: string) => new Uint8Array(Buffer.from(value.replace(/^0x/, ''), 'hex'));

function toScVal(arg: Arg): xdr.ScVal {
  switch (arg.kind) {
    case 'address':
      return nativeToScVal(Address.fromString(arg.value), { type: 'address' });
    case 'nativeAddress':
      return nativeToScVal(arg.value, { type: 'address' });
    case 'u128':
      return nativeToScVal(BigInt(arg.value), { type: 'u128' });
    case 'bytes':
      return nativeToScVal(fromHex(arg.value), { type: 'bytes' });
  }
}

function invokeOperation(c: InvokeCase) {
  return new Contract(c.contract).call(c.method, ...c.args.map(toScVal));
}

function build(source: Account, fee: string, ops: xdr.Operation[]): Transaction {
  const builder = new TransactionBuilder(source, { fee, networkPassphrase: PUBLIC, timebounds: FIXED_TIMEBOUNDS });
  for (const op of ops) builder.addOperation(op);
  return builder.build();
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

function toTxFixture(value: unknown): TxFixture {
  if (isRecord(value) && typeof value.envelopeXdr === 'string' && typeof value.hash === 'string') {
    return { envelopeXdr: value.envelopeXdr, hash: value.hash };
  }
  throw new Error(`not a transaction fixture: ${JSON.stringify(value)}`);
}

function expectTx(tx: Transaction | FeeBumpTransaction, expected: TxFixture) {
  expect(tx.toXDR()).toBe(expected.envelopeXdr);
  expect(hex(tx.hash())).toBe(expected.hash);
}

describe('fixtures', () => {
  it('were captured from 15.1.0 with the same keys', () => {
    expect(fixtures.version).toBe('15.1.0');
    expect(user.publicKey()).toBe(fixtures.keys.user.publicKey);
    expect(sponsor.publicKey()).toBe(fixtures.keys.sponsor.publicKey);
    expect(feePayer.publicKey()).toBe(fixtures.keys.feePayer.publicKey);
    expect(newAccount.publicKey()).toBe(fixtures.keys.newAccount.publicKey);
  });
});

describe.each(Object.keys(fixtures.invokes))('contract invoke %s', name => {
  const fixture = fixtures.invokes[name];
  const op = () => invokeOperation(fixture.input);

  it('encodes the operation identically', () => {
    expect(op().toXdr('base64')).toBe(fixture.operationXdr);
  });

  it('builds the unsigned envelope identically', () => {
    expectTx(build(new Account(user.publicKey(), '1000'), '100', [op()]), fixture.unsigned);
  });

  it('builds the TimeoutInfinite envelope identically', () => {
    const tx = new TransactionBuilder(new Account(user.publicKey(), '1000'), { fee: '100', networkPassphrase: PUBLIC })
      .addOperation(op())
      .setTimeout(TimeoutInfinite)
      .build();
    expectTx(tx, fixture.timeoutInfinite);
  });

  it('assembles a simulated transaction identically, unsigned and signed', () => {
    const tx = build(new Account(user.publicKey(), '1000'), '100', [op()]);
    const simulation = rpc.parseRawSimulation(fixture.simulation);
    expectTx(rpc.assembleTransaction(tx, simulation).build(), fixture.assembled);
    const signed = rpc.assembleTransaction(tx, simulation).build();
    signed.sign(user);
    expectTx(signed, fixture.assembledSigned);
  });
});

describe('classic transactions', () => {
  it('restore footprint', () => {
    const f = fixtures.transactions.restoreFootprint;
    const tx = new TransactionBuilder(new Account(user.publicKey(), f.sequence), {
      fee: f.fee,
      timebounds: FIXED_TIMEBOUNDS,
    })
      .setNetworkPassphrase(PUBLIC)
      .setSorobanData(new SorobanDataBuilder(f.transactionData).build())
      .addOperation(Operation.restoreFootprint({}))
      .build();
    tx.sign(user);
    expectTx(tx, f);
  });

  it('change trust', () => {
    const f = fixtures.transactions.changeTrust;
    const tx = build(new Account(user.publicKey(), f.sequence), '100', [
      Operation.changeTrust({ asset: new Asset('USDC', USDC_ISSUER) }),
      Operation.changeTrust({ asset: new Asset('sodaETH', SODA_ISSUER) }),
    ]);
    tx.sign(user);
    expectTx(tx, f);
  });

  it('sponsored account creation, signed by the new account', () => {
    const f = fixtures.transactions.sponsoredCreate;
    const tx = build(new Account(sponsor.publicKey(), f.sequence), f.fee, [
      Operation.beginSponsoringFutureReserves({ sponsoredId: newAccount.publicKey() }),
      Operation.createAccount({ destination: newAccount.publicKey(), startingBalance: '0' }),
      Operation.endSponsoringFutureReserves({ source: newAccount.publicKey() }),
    ]);
    expect(hex(tx.hash())).toBe(f.unsignedHash);
    tx.sign(newAccount);
    const signature = tx.signatures[0]?.signature;
    expect(signature && hex(signature.toBytes())).toBe(f.newAccountSignature);
    expect(signature && newAccount.verify(tx.hash(), signature)).toBe(f.newAccountVerifies);
    expectTx(tx, f);
  });

  it('fee bump, and parses it back as a fee bump', () => {
    const f = fixtures.transactions.feeBump;
    const send = fixtures.invokes.sendMessage.input;
    const inner = build(new Account(user.publicKey(), '5000'), '100', [invokeOperation(send)]);
    inner.sign(user);
    expect(inner.toXDR()).toBe(f.innerEnvelopeXdr);
    const bump = TransactionBuilder.buildFeeBumpTransaction(feePayer, '500', inner, PUBLIC);
    bump.sign(feePayer);
    expectTx(bump, f);
    const parsed = TransactionBuilder.fromXDR(bump.toXDR(), PUBLIC);
    expect(parsed instanceof FeeBumpTransaction).toBe(f.isFeeBump);
    expect(parsed instanceof FeeBumpTransaction && hex(parsed.innerTransaction.hash())).toBe(f.innerHash);
  });

  it('round-trips every fixture envelope through fromXDR', () => {
    const envelopes: TxFixture[] = [
      ...Object.values(fixtures.transactions).map(toTxFixture),
      ...Object.values(fixtures.invokes).map(c => toTxFixture(isRecord(c) ? c.assembledSigned : c)),
    ];
    for (const f of envelopes) {
      const tx = TransactionBuilder.fromXDR(f.envelopeXdr, PUBLIC);
      expect(tx.toXDR()).toBe(f.envelopeXdr);
      expect(hex(tx.hash())).toBe(f.hash);
    }
  });
});

describe('Soroban values', () => {
  const max128 = 340282366920938463463374607431768211455n;

  it('encodes values identically', () => {
    expect(nativeToScVal(max128, { type: 'u128' }).toXdr('base64')).toBe(fixtures.scvals.u128);
    expect(nativeToScVal(-170141183460469231731687303715884105728n, { type: 'i128' }).toXdr('base64')).toBe(
      fixtures.scvals.i128Negative,
    );
    expect(xdr.ScVal.scvU32(7).toXdr('base64')).toBe(fixtures.scvals.u32);
    expect(nativeToScVal(fromHex('00ff10'), { type: 'bytes' }).toXdr('base64')).toBe(fixtures.scvals.bytes);
  });

  it('decodes integers identically', () => {
    expect(scValToBigInt(nativeToScVal(max128, { type: 'u128' })).toString()).toBe(fixtures.scvals.scValToBigInt.u128);
    expect(scValToBigInt(nativeToScVal(-5n, { type: 'i128' })).toString()).toBe(
      fixtures.scvals.scValToBigInt.i128Negative,
    );
    expect(scValToBigInt(xdr.ScVal.scvU64(18446744073709551615n)).toString()).toBe(fixtures.scvals.scValToBigInt.u64);
  });
});

describe('addresses and keys', () => {
  const a = fixtures.addresses;

  it('encodes addresses as ScVal identically and decodes them back', () => {
    expect(Address.fromString(user.publicKey()).toScVal().toXdr('hex')).toBe(a.accountScValHex);
    expect(Address.fromString(ASSET_MANAGER).toScVal().toXdr('hex')).toBe(a.contractScValHex);
    expect(Address.fromScVal(xdr.ScVal.fromXdr(a.contractScValHex, 'hex')).toString()).toBe(ASSET_MANAGER);
  });

  it('handles muxed accounts and strkey checks identically', () => {
    expect(new MuxedAccount(new Account(user.publicKey(), '0'), '42').accountId()).toBe(a.muxed);
    expect(MuxedAccount.fromAddress(a.muxed, '0').baseAccount().accountId()).toBe(a.muxedBase);
    for (const [address, valid] of Object.entries(a.isValidContract)) {
      expect(StrKey.isValidContract(address)).toBe(valid);
    }
    for (const [address, valid] of Object.entries(a.isValidMed25519)) {
      expect(StrKey.isValidMed25519PublicKey(address)).toBe(valid);
    }
    expect(() => Keypair.fromPublicKey(ASSET_MANAGER)).toThrow();
    expect(a.invalidPublicKeyRejected).toBe(true);
  });

  it('derives asset contract ids identically', () => {
    expect(Asset.native().contractId(PUBLIC)).toBe(a.assetContractIds.native);
    expect(new Asset('USDC', USDC_ISSUER).contractId(PUBLIC)).toBe(a.assetContractIds.USDC);
  });

  it('signs and verifies identically', () => {
    const s = fixtures.signatures;
    const message = fromHex(s.message);
    expect(hex(user.sign(message))).toBe(s.signature);
    expect(verify(message, fromHex(s.signature), user.rawPublicKey())).toBe(s.verify);
    expect(verify(new TextEncoder().encode('sodax parit!'), fromHex(s.signature), user.rawPublicKey())).toBe(
      s.verifyTampered,
    );
  });
});
