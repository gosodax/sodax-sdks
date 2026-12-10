import * as ecc from '@bitcoinerlab/secp256k1';
import { crypto as btcCrypto, networks, payments, type Psbt, Transaction } from 'bitcoinjs-lib';
import { bytesToHex, type Hex } from 'viem';
import { describe, expect, it } from 'vitest';
import {
  assertBitcoinMpcDeposit,
  BITCOIN_DUST_SAT,
  bitcoinMpcMemoScript,
  buildBitcoinMpcDeposit,
  MIN_SPENDABLE_UTXO_SAT,
  toSignedBitcoinTransaction,
  type BitcoinMpcUtxo,
} from './bitcoin-mpc-tx.js';
import { parseBitcoinMpcAddress, type BitcoinMpcAddressKind } from './bitcoin-mpc-utils.js';

const PRIV = Buffer.from('11'.repeat(32), 'hex');
const PUB = Buffer.from(ecc.pointFromScalar(PRIV, true) ?? []);
const X_ONLY = PUB.subarray(1);
const RESERVE = parseBitcoinMpcAddress('bc1qmml7kkhmkaxazntnpevs4tjr9jw4r35z2ltcdy').script;
const MEMO: Hex = `0x${'ab'.repeat(32)}`;
const FEE_RATE = 2;

function addressOf(kind: BitcoinMpcAddressKind): string {
  const network = networks.bitcoin;
  const payment =
    kind === 'p2pkh'
      ? payments.p2pkh({ pubkey: PUB, network })
      : kind === 'p2wpkh'
        ? payments.p2wpkh({ pubkey: PUB, network })
        : payments.p2tr({ internalPubkey: X_ONLY, network });
  if (!payment.address) throw new Error('no address');
  return payment.address;
}

/** A funding transaction paying `values` to the owner, so legacy inputs have a real previous transaction. */
function fundingUtxos(kind: BitcoinMpcAddressKind, values: bigint[]): BitcoinMpcUtxo[] {
  const owner = parseBitcoinMpcAddress(addressOf(kind));
  const prev = new Transaction();
  prev.addInput(Buffer.alloc(32, 7), 0);
  for (const v of values) prev.addOutput(Buffer.from(owner.script), Number(v));
  const prevTxHex = prev.toHex();
  return values.map((value, vout) => ({ txid: prev.getId(), vout, value, prevTxHex }));
}

const ecdsaSigner = { publicKey: PUB, sign: (h: Buffer) => Buffer.from(ecc.sign(h, PRIV)) };
function taprootSigner() {
  let priv = PRIV;
  if (PUB[0] === 3) priv = Buffer.from(ecc.privateNegate(priv));
  const tweaked = Buffer.from(ecc.privateAdd(priv, btcCrypto.taggedHash('TapTweak', X_ONLY)) ?? []);
  const outKey = Buffer.from(ecc.xOnlyPointFromScalar(tweaked));
  return {
    publicKey: Buffer.concat([Buffer.from([2]), outKey]),
    sign: (h: Buffer) => Buffer.from(ecc.sign(h, tweaked)),
    signSchnorr: (h: Buffer) => Buffer.from(ecc.signSchnorr(h, tweaked)),
  };
}

function build(kind: BitcoinMpcAddressKind, values: bigint[], amount: bigint) {
  const owner = parseBitcoinMpcAddress(addressOf(kind));
  const built = buildBitcoinMpcDeposit({
    owner,
    tapInternalKey: kind === 'p2tr' ? X_ONLY : undefined,
    utxos: fundingUtxos(kind, values),
    reserveScript: RESERVE,
    amount,
    memo: MEMO,
    feeRate: FEE_RATE,
  });
  return { owner, built };
}

function sign(psbt: Psbt, kind: BitcoinMpcAddressKind): Transaction {
  psbt.signAllInputs(kind === 'p2tr' ? taprootSigner() : ecdsaSigner);
  psbt.finalizeAllInputs();
  return psbt.extractTransaction();
}

describe.each(['p2pkh', 'p2wpkh', 'p2tr'] as const)('buildBitcoinMpcDeposit — %s sender', kind => {
  it('pays exactly one reserve output at index 0, one memo, and change only to the sender', () => {
    const { owner, built } = build(kind, [50_000n, 30_000n], 60_000n);
    const tx = sign(built.psbt, kind);
    expect(tx.outs[0]?.script.equals(Buffer.from(RESERVE))).toBe(true);
    expect(BigInt(tx.outs[0]?.value ?? 0)).toBe(60_000n);
    const memos = tx.outs.filter(o => o.script[0] === 0x6a);
    expect(memos).toHaveLength(1);
    expect(bytesToHex(memos[0]?.script ?? new Uint8Array())).toBe(`0x6a20${'ab'.repeat(32)}`);
    const rest = tx.outs.slice(2);
    expect(rest.every(o => o.script.equals(Buffer.from(owner.script)))).toBe(true);
    expect(() =>
      assertBitcoinMpcDeposit(tx, built, { owner, reserveScript: RESERVE, amount: 60_000n, memo: MEMO }),
    ).not.toThrow();
  });

  it('prices at least the fee rate on the signed size', () => {
    const { built } = build(kind, [50_000n, 30_000n], 60_000n);
    const tx = sign(built.psbt, kind);
    expect(Number(built.fee)).toBeGreaterThanOrEqual(tx.virtualSize() * FEE_RATE);
  });

  it('folds change under dust into the fee', () => {
    // 700 sat over the amount leaves change under dust once the change output is priced, for every sender type.
    const { built } = build(kind, [20_000n], 19_300n);
    expect(built.change).toBe(0n);
    expect(built.psbt.txOutputs).toHaveLength(2);
    expect(built.fee).toBe(700n);
  });

  it('refuses when the UTXOs cannot cover amount and fee', () => {
    expect(() => build(kind, [10_000n], 10_000n)).toThrow(/not enough spendable BTC/);
  });

  it('detects an output redirected after signing', () => {
    const { owner, built } = build(kind, [50_000n], 20_000n);
    const tx = sign(built.psbt, kind);
    const tampered = Transaction.fromHex(tx.toHex());
    const changeOut = tampered.outs[2];
    if (changeOut)
      changeOut.script = Buffer.from(parseBitcoinMpcAddress('bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4').script);
    expect(() =>
      assertBitcoinMpcDeposit(tampered, built, { owner, reserveScript: RESERVE, amount: 20_000n, memo: MEMO }),
    ).toThrow(/other than the reserve or the sender/);
  });

  it('detects a different memo', () => {
    const { owner, built } = build(kind, [50_000n], 20_000n);
    const tx = sign(built.psbt, kind);
    expect(() =>
      assertBitcoinMpcDeposit(tx, built, {
        owner,
        reserveScript: RESERVE,
        amount: 20_000n,
        memo: `0x${'cd'.repeat(32)}`,
      }),
    ).toThrow(/memo/);
  });
});

describe('buildBitcoinMpcDeposit — selection', () => {
  it(`skips UTXOs at or below ${MIN_SPENDABLE_UTXO_SAT} sat, which may hold an inscription`, () => {
    const { built } = build('p2tr', [MIN_SPENDABLE_UTXO_SAT, 40_000n], 20_000n);
    expect(built.inputs.map(u => u.value)).toEqual([40_000n]);
  });

  it('refuses a deposit under dust', () => {
    expect(() => build('p2wpkh', [50_000n], BITCOIN_DUST_SAT - 1n)).toThrow(/dust/);
  });

  it('refuses a Taproot deposit without the internal key', () => {
    const owner = parseBitcoinMpcAddress(addressOf('p2tr'));
    expect(() =>
      buildBitcoinMpcDeposit({
        owner,
        utxos: fundingUtxos('p2tr', [50_000n]),
        reserveScript: RESERVE,
        amount: 20_000n,
        memo: MEMO,
        feeRate: FEE_RATE,
      }),
    ).toThrow(/internal key/);
  });

  it('refuses a legacy input whose previous transaction does not match', () => {
    const owner = parseBitcoinMpcAddress(addressOf('p2pkh'));
    const [utxo] = fundingUtxos('p2pkh', [50_000n]);
    if (!utxo) throw new Error('no utxo');
    expect(() =>
      buildBitcoinMpcDeposit({
        owner,
        utxos: [{ ...utxo, value: 49_999n }],
        reserveScript: RESERVE,
        amount: 20_000n,
        memo: MEMO,
        feeRate: FEE_RATE,
      }),
    ).toThrow(/does not match/);
  });
});

describe('toSignedBitcoinTransaction', () => {
  it.each([
    ['a raw transaction', (tx: Transaction, _p: Psbt) => tx.toHex()],
    ['a finalized PSBT in hex', (_tx: Transaction, p: Psbt) => p.toHex()],
    ['a finalized PSBT in base64', (_tx: Transaction, p: Psbt) => p.toBase64()],
  ])('reads %s', (_label, encode) => {
    const { built } = build('p2wpkh', [50_000n], 20_000n);
    const tx = sign(built.psbt, 'p2wpkh');
    expect(toSignedBitcoinTransaction(encode(tx, built.psbt)).getId()).toBe(tx.getId());
  });

  it('finalizes a signed but unfinalized PSBT', () => {
    const { built } = build('p2tr', [50_000n], 20_000n);
    built.psbt.signAllInputs(taprootSigner());
    const tx = toSignedBitcoinTransaction(built.psbt.toBase64());
    expect(tx.ins[0]?.witness).toHaveLength(1);
  });
});

describe('assertBitcoinMpcDeposit — sighash', () => {
  it('refuses a P2WPKH input signed SIGHASH_NONE, which would skip the payload hook', () => {
    const { owner, built } = build('p2wpkh', [50_000n], 20_000n);
    built.psbt.updateInput(0, { sighashType: Transaction.SIGHASH_NONE });
    built.psbt.signAllInputs(ecdsaSigner, [Transaction.SIGHASH_NONE]);
    built.psbt.finalizeAllInputs();
    const tx = built.psbt.extractTransaction();
    expect(() =>
      assertBitcoinMpcDeposit(tx, built, { owner, reserveScript: RESERVE, amount: 20_000n, memo: MEMO }),
    ).toThrow(/sighash is not ALL/);
  });

  it('builds the memo script from a 32-byte hash only', () => {
    expect(() => bitcoinMpcMemoScript('0x1234')).toThrow(/32 bytes/);
  });
});
