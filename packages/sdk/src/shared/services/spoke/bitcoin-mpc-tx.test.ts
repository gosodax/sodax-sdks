import * as ecc from '@bitcoinerlab/secp256k1';
import { BITCOIN_DUST_SATS } from '@sodax/types';
import { crypto as btcCrypto, networks, payments, type Psbt, Transaction } from 'bitcoinjs-lib';
import { bytesToHex, type Hex } from 'viem';
import { describe, expect, it } from 'vitest';
import {
  assertBitcoinMpcDeposit,
  bitcoinMpcMemoScript,
  buildBitcoinMpcDepositPsbt,
  MAX_DEPOSIT_INPUTS,
  MIN_SPENDABLE_UTXO_SAT,
  selectBitcoinMpcInputs,
  maxBitcoinMpcDepositAmount,
  selectableBitcoinMpcUtxos,
  spendableBitcoinMpcBalance,
  readSignedBitcoinTx,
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
function fundingUtxos(kind: BitcoinMpcAddressKind, values: bigint[], address = addressOf(kind)): BitcoinMpcUtxo[] {
  const owner = parseBitcoinMpcAddress(address);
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

/** Selects and builds in one step, as `deposit` does. */
function buildBitcoinMpcDeposit(
  params: Parameters<typeof selectBitcoinMpcInputs>[0] &
    Omit<Parameters<typeof buildBitcoinMpcDepositPsbt>[0], 'selected'>,
) {
  return buildBitcoinMpcDepositPsbt({ ...params, selected: selectBitcoinMpcInputs(params) });
}

function build(kind: BitcoinMpcAddressKind, values: bigint[], amount: bigint, address = addressOf(kind)) {
  const owner = parseBitcoinMpcAddress(address);
  const built = buildBitcoinMpcDeposit({
    owner,
    tapInternalKey: kind === 'p2tr' ? X_ONLY : undefined,
    utxos: fundingUtxos(kind, values, address),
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

  it('detects an output value changed after signing, which would skim the fee', () => {
    const { owner, built } = build(kind, [50_000n], 20_000n);
    const tx = sign(built.psbt, kind);
    const tampered = Transaction.fromHex(tx.toHex());
    const changeOut = tampered.outs[2];
    if (changeOut) changeOut.value -= 1_000;
    expect(() =>
      assertBitcoinMpcDeposit(tampered, built, { owner, reserveScript: RESERVE, amount: 20_000n, memo: MEMO }),
    ).toThrow(/fee is/);
  });

  it('detects an input swapped for one that was not built', () => {
    const { owner, built } = build(kind, [50_000n], 20_000n);
    const tx = sign(built.psbt, kind);
    const tampered = Transaction.fromHex(tx.toHex());
    const input = tampered.ins[0];
    if (input) input.hash = Buffer.alloc(32, 0xbe);
    expect(() =>
      assertBitcoinMpcDeposit(tampered, built, { owner, reserveScript: RESERVE, amount: 20_000n, memo: MEMO }),
    ).toThrow(/input 0 is not/);
  });
});

describe('buildBitcoinMpcDeposit — selection', () => {
  it.each([
    ['p2pkh', 1_000n],
    ['p2wpkh', 1_000n],
    ['p2tr', 10_000n],
  ] as const)('%s: leaves UTXOs of %s sat or less alone, which may hold an inscription', (kind, floor) => {
    const utxos = fundingUtxos(kind, [floor, floor + 1n]);
    expect(selectableBitcoinMpcUtxos(utxos, kind, 1).map(u => u.value)).toEqual([floor + 1n]);
  });

  it(`spends at most ${MAX_DEPOSIT_INPUTS} UTXOs, the largest ones`, () => {
    const values = Array.from({ length: MAX_DEPOSIT_INPUTS + 1 }, (_, i) => 20_000n + BigInt(i));
    const selected = selectableBitcoinMpcUtxos(fundingUtxos('p2wpkh', values), 'p2wpkh', FEE_RATE);
    expect(selected).toHaveLength(MAX_DEPOSIT_INPUTS);
    expect(selected.map(u => u.value)).not.toContain(20_000n);
    expect(() => build('p2wpkh', values, 20_000n * BigInt(MAX_DEPOSIT_INPUTS))).toThrow(/not enough spendable BTC/);
  });

  it('stops at a changeless single input instead of adding another that only raises the fee', () => {
    // 20,500 sat covers 20,000 changelessly (leftover under dust folds into the fee); the second coin must be left out.
    const { built } = build('p2wpkh', [20_500n, 20_300n], 20_000n);
    expect(built.inputs.map(u => u.value)).toEqual([20_500n]);
    expect(built.change).toBe(0n);
  });

  it('gives a leftover too small for change to the fee instead of adding an input', () => {
    // At 2 sat/vB a 20,900 sat coin leaves about 600 after the fee: over dust, but not once a change output is paid for.
    const { built } = build('p2wpkh', [20_900n, 20_300n], 20_000n);
    expect(built.inputs.map(u => u.value)).toEqual([20_900n]);
    expect(built.fee).toBe(900n);
  });

  it('skips a UTXO worth less than its own input fee at a high fee rate', () => {
    const utxos: BitcoinMpcUtxo[] = [
      { txid: 'a'.repeat(64), vout: 0, value: 12_000n },
      { txid: 'b'.repeat(64), vout: 0, value: 60_000n },
    ];
    // A P2PKH input is ~148 vB; at 100 sat/vB it costs ~14,800 sat, so the 12,000 sat coin is uneconomic.
    expect(selectableBitcoinMpcUtxos(utxos, 'p2pkh', 100).map(u => u.value)).toEqual([60_000n]);
  });

  it('spendableBitcoinMpcBalance sums only the coins a deposit could select', () => {
    const utxos: BitcoinMpcUtxo[] = [546n, MIN_SPENDABLE_UTXO_SAT.p2wpkh, 30_000n, 40_000n].map((value, vout) => ({
      txid: vout.toString(16).padStart(64, '0'),
      vout,
      value,
    }));
    expect(spendableBitcoinMpcBalance(utxos, 'p2wpkh', 2)).toBe(70_000n);
  });

  it.each([
    'p2pkh',
    'p2wpkh',
    'p2tr',
  ] as const)('maxBitcoinMpcDepositAmount is the last amount %s coins pay for', kind => {
    const values = [60_000n, 30_000n, MIN_SPENDABLE_UTXO_SAT[kind]];
    const max = maxBitcoinMpcDepositAmount(fundingUtxos(kind, values), kind, FEE_RATE);
    const { built } = build(kind, values, max);
    expect(built.inputs.map(u => u.value)).toEqual([60_000n, 30_000n]);
    expect(built.change).toBe(0n);
    expect(() => build(kind, values, max + 1n)).toThrow(/not enough spendable BTC/);
  });

  it('maxBitcoinMpcDepositAmount is 0 when the fee leaves less than dust, or there are no coins', () => {
    // One bc1q input without change is 153 vB, so 1,530 sat at 10 sat/vB.
    const max = (value: bigint) => maxBitcoinMpcDepositAmount(fundingUtxos('p2wpkh', [value]), 'p2wpkh', 10);
    expect(max(1_530n + BITCOIN_DUST_SATS)).toBe(BITCOIN_DUST_SATS);
    expect(max(1_529n + BITCOIN_DUST_SATS)).toBe(0n);
    expect(maxBitcoinMpcDepositAmount([], 'p2wpkh', FEE_RATE)).toBe(0n);
  });

  it('refuses a deposit under dust', () => {
    expect(() => build('p2wpkh', [50_000n], BITCOIN_DUST_SATS - 1n)).toThrow(/dust/);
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

describe('readSignedBitcoinTx', () => {
  it.each([
    ['a raw transaction', (tx: Transaction, _p: Psbt) => tx.toHex()],
    ['a raw transaction with 0x', (tx: Transaction, _p: Psbt) => `0x${tx.toHex()}`],
    ['a signed PSBT in hex', (_tx: Transaction, p: Psbt) => p.toHex()],
    ['a signed PSBT in base64', (_tx: Transaction, p: Psbt) => p.toBase64()],
  ])('reads %s', (_label, encode) => {
    const { built } = build('p2wpkh', [50_000n], 20_000n);
    const unsigned = built.psbt.toBase64();
    const tx = sign(built.psbt, 'p2wpkh');
    expect(readSignedBitcoinTx(encode(tx, built.psbt), unsigned)).toEqual({ txHash: tx.getId(), rawTx: tx.toHex() });
  });

  it.each(['p2pkh', 'p2tr'] as const)('reads a signed %s deposit', kind => {
    const { built } = build(kind, [50_000n], 20_000n);
    const unsigned = built.psbt.toBase64();
    const tx = sign(built.psbt, kind);
    expect(readSignedBitcoinTx(tx.toHex(), unsigned).txHash).toBe(tx.getId());
  });

  it.each<[string, (tx: Transaction) => void]>([
    ['another amount', tx => Object.assign(tx.outs[0] ?? {}, { value: 19_999 })],
    ['another recipient', tx => Object.assign(tx.outs[0] ?? {}, { script: tx.outs[2]?.script })],
    ['another memo', tx => tx.outs[1]?.script.fill(0xcd, 2)],
    ['an extra output', tx => tx.addOutput(Buffer.from(RESERVE), 1_000)],
    ['its outputs in another order', tx => tx.outs.reverse()],
    ['another coin', tx => Object.assign(tx.ins[0] ?? {}, { index: 7 })],
    ['a missing coin', tx => tx.ins.pop()],
  ])('refuses a signed payment with %s', (_label, change) => {
    const { built } = build('p2wpkh', [30_000n, 30_000n], 40_000n);
    const unsigned = built.psbt.toBase64();
    const tx = sign(built.psbt, 'p2wpkh');
    expect(readSignedBitcoinTx(tx.toHex(), unsigned).txHash).toBe(tx.getId());
    change(tx);
    expect(() => readSignedBitcoinTx(tx.toHex(), unsigned)).toThrow(/different payment/);
  });

  it('refuses anything not fully signed', () => {
    const { built } = build('p2wpkh', [30_000n, 30_000n], 40_000n);
    const psbt = built.psbt.toBase64();
    expect(() => readSignedBitcoinTx(psbt, psbt)).toThrow();
    const unsigned = sign(built.psbt.clone(), 'p2wpkh');
    unsigned.ins[1]?.witness.splice(0);
    expect(() => readSignedBitcoinTx(unsigned.toHex(), psbt)).toThrow(/not fully signed/);
    expect(() => readSignedBitcoinTx('not a transaction', psbt)).toThrow();
  });
});

describe('assertBitcoinMpcDeposit — inputs', () => {
  it('refuses a transaction missing one of the built inputs', () => {
    const { owner, built } = build('p2wpkh', [30_000n, 30_000n], 40_000n);
    const tx = sign(built.psbt, 'p2wpkh');
    tx.ins.pop();
    expect(() =>
      assertBitcoinMpcDeposit(tx, built, { owner, reserveScript: RESERVE, amount: 40_000n, memo: MEMO }),
    ).toThrow(/1 inputs, built 2/);
  });

  it('refuses an input signed by a key other than the sender', () => {
    const { owner, built } = build('p2wpkh', [50_000n], 20_000n);
    const tx = sign(built.psbt, 'p2wpkh');
    const witness = tx.ins[0]?.witness;
    if (witness) witness[1] = Buffer.from(ecc.pointFromScalar(Buffer.from('22'.repeat(32), 'hex'), true) ?? []);
    expect(() =>
      assertBitcoinMpcDeposit(tx, built, { owner, reserveScript: RESERVE, amount: 20_000n, memo: MEMO }),
    ).toThrow(/foreign key/);
  });

  it('refuses an uncompressed legacy key in both signing paths, since no withdraw signature can match it', () => {
    const publicKey = Buffer.from(ecc.pointFromScalar(PRIV, false) ?? []);
    const { address } = payments.p2pkh({ pubkey: publicKey, network: networks.bitcoin });
    const { owner, built } = build('p2pkh', [50_000n], 20_000n, address);
    built.psbt.signAllInputs({ ...ecdsaSigner, publicKey });
    const tx = toSignedBitcoinTransaction(built.psbt.toBase64());
    expect(() =>
      assertBitcoinMpcDeposit(tx, built, { owner, reserveScript: RESERVE, amount: 20_000n, memo: MEMO }),
    ).toThrow(/uncompressed public key/);
    expect(() => readSignedBitcoinTx(tx.toHex(), built.psbt.toBase64())).toThrow(/uncompressed public key/);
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
