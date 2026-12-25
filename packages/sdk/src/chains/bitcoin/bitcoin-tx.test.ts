import { secp256k1 } from '@noble/curves/secp256k1';
import { KeyPair } from '@sodax/bitcoin-sdk';
import { BITCOIN_DUST_SATS } from '@sodax/types';
import { crypto as btcCrypto, networks, payments, type Psbt, Transaction } from 'bitcoinjs-lib';
import { bytesToHex, type Hex } from 'viem';
import { describe, expect, it } from 'vitest';
import {
  assertBitcoinDeposit,
  bitcoinMemoScript,
  buildBitcoinDepositPsbt,
  MAX_DEPOSIT_INPUTS,
  MIN_SPENDABLE_UTXO_SAT,
  selectBitcoinInputs,
  selectableBitcoinUtxos,
  spendableBitcoinBalance,
  readSignedBitcoinTx,
  toSignedBitcoinTransaction,
  type BitcoinUtxo,
} from './bitcoin-tx.js';
import { parseBitcoinAddress, type BitcoinAddressKind } from '../../delivery/bitcoin.js';

const PRIV = Buffer.from('11'.repeat(32), 'hex');
const KEY = new KeyPair(PRIV, networks.bitcoin);
const PUB = KEY.publicKey;
const X_ONLY = KEY.xOnlyPublicKey;
const RESERVE = parseBitcoinAddress('bc1qmml7kkhmkaxazntnpevs4tjr9jw4r35z2ltcdy').script;
const MEMO: Hex = `0x${'ab'.repeat(32)}`;
const FEE_RATE = 2;

function addressOf(kind: BitcoinAddressKind): string {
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
function fundingUtxos(kind: BitcoinAddressKind, values: bigint[], address = addressOf(kind)): BitcoinUtxo[] {
  const owner = parseBitcoinAddress(address);
  const prev = new Transaction();
  prev.addInput(Buffer.alloc(32, 7), 0);
  for (const v of values) prev.addOutput(Buffer.from(owner.script), Number(v));
  const prevTxHex = prev.toHex();
  return values.map((value, vout) => ({ txid: prev.getId(), vout, value, prevTxHex }));
}

const taprootKey = KEY.tweak(btcCrypto.taggedHash('TapTweak', X_ONLY));

/** Selects and builds in one step, as `deposit` does. */
async function buildBitcoinDeposit(
  params: Parameters<typeof selectBitcoinInputs>[0] & Omit<Parameters<typeof buildBitcoinDepositPsbt>[0], 'selected'>,
) {
  return buildBitcoinDepositPsbt({ ...params, selected: selectBitcoinInputs(params) });
}

async function build(kind: BitcoinAddressKind, values: bigint[], amount: bigint, address = addressOf(kind)) {
  const owner = parseBitcoinAddress(address);
  const built = await buildBitcoinDeposit({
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

function sign(psbt: Psbt, kind: BitcoinAddressKind): Transaction {
  psbt.signAllInputs(kind === 'p2tr' ? taprootKey : KEY);
  psbt.finalizeAllInputs();
  return psbt.extractTransaction();
}

describe.each(['p2pkh', 'p2wpkh', 'p2tr'] as const)('buildBitcoinDeposit — %s sender', kind => {
  it('pays exactly one reserve output at index 0, one memo, and change only to the sender', async () => {
    const { owner, built } = await build(kind, [50_000n, 30_000n], 60_000n);
    const tx = sign(built.psbt, kind);
    expect(tx.outs[0]?.script.equals(Buffer.from(RESERVE))).toBe(true);
    expect(BigInt(tx.outs[0]?.value ?? 0)).toBe(60_000n);
    const memos = tx.outs.filter(o => o.script[0] === 0x6a);
    expect(memos).toHaveLength(1);
    expect(bytesToHex(memos[0]?.script ?? new Uint8Array())).toBe(`0x6a20${'ab'.repeat(32)}`);
    const rest = tx.outs.slice(2);
    expect(rest.every(o => o.script.equals(Buffer.from(owner.script)))).toBe(true);
    await assertBitcoinDeposit(tx, built, { owner, reserveScript: RESERVE, amount: 60_000n, memo: MEMO });
  });

  it('prices at least the fee rate on the signed size', async () => {
    const { built } = await build(kind, [50_000n, 30_000n], 60_000n);
    const tx = sign(built.psbt, kind);
    expect(Number(built.fee)).toBeGreaterThanOrEqual(tx.virtualSize() * FEE_RATE);
  });

  it('folds change under dust into the fee', async () => {
    // 700 sat over the amount leaves change under dust once the change output is priced, for every sender type.
    const { built } = await build(kind, [20_000n], 19_300n);
    expect(built.change).toBe(0n);
    expect(built.psbt.txOutputs).toHaveLength(2);
    expect(built.fee).toBe(700n);
  });

  it('refuses when the UTXOs cannot cover amount and fee', async () => {
    await expect(build(kind, [10_000n], 10_000n)).rejects.toThrow(/not enough spendable BTC/);
  });

  it('detects an output redirected after signing', async () => {
    const { owner, built } = await build(kind, [50_000n], 20_000n);
    const tx = sign(built.psbt, kind);
    const tampered = Transaction.fromHex(tx.toHex());
    const changeOut = tampered.outs[2];
    if (changeOut)
      changeOut.script = Buffer.from(parseBitcoinAddress('bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4').script);
    await expect(
      assertBitcoinDeposit(tampered, built, { owner, reserveScript: RESERVE, amount: 20_000n, memo: MEMO }),
    ).rejects.toThrow(/other than the reserve or the sender/);
  });

  it('detects a different memo', async () => {
    const { owner, built } = await build(kind, [50_000n], 20_000n);
    const tx = sign(built.psbt, kind);
    await expect(
      assertBitcoinDeposit(tx, built, {
        owner,
        reserveScript: RESERVE,
        amount: 20_000n,
        memo: `0x${'cd'.repeat(32)}`,
      }),
    ).rejects.toThrow(/memo/);
  });

  it('detects an output value changed after signing, which would skim the fee', async () => {
    const { owner, built } = await build(kind, [50_000n], 20_000n);
    const tx = sign(built.psbt, kind);
    const tampered = Transaction.fromHex(tx.toHex());
    const changeOut = tampered.outs[2];
    if (changeOut) changeOut.value -= 1_000;
    await expect(
      assertBitcoinDeposit(tampered, built, { owner, reserveScript: RESERVE, amount: 20_000n, memo: MEMO }),
    ).rejects.toThrow(/fee is/);
  });

  it('detects an input swapped for one that was not built', async () => {
    const { owner, built } = await build(kind, [50_000n], 20_000n);
    const tx = sign(built.psbt, kind);
    const tampered = Transaction.fromHex(tx.toHex());
    const input = tampered.ins[0];
    if (input) input.hash = Buffer.alloc(32, 0xbe);
    await expect(
      assertBitcoinDeposit(tampered, built, { owner, reserveScript: RESERVE, amount: 20_000n, memo: MEMO }),
    ).rejects.toThrow(/input 0 is not/);
  });
});

describe('buildBitcoinDeposit — selection', () => {
  it.each([
    ['p2pkh', 1_000n],
    ['p2wpkh', 1_000n],
    ['p2tr', 10_000n],
  ] as const)('%s: leaves UTXOs of %s sat or less alone, which may hold an inscription', (kind, floor) => {
    const utxos = fundingUtxos(kind, [floor, floor + 1n]);
    expect(selectableBitcoinUtxos(utxos, kind, 1).map(u => u.value)).toEqual([floor + 1n]);
  });

  it(`spends at most ${MAX_DEPOSIT_INPUTS} UTXOs, the largest ones`, async () => {
    const values = Array.from({ length: MAX_DEPOSIT_INPUTS + 1 }, (_, i) => 20_000n + BigInt(i));
    const selected = selectableBitcoinUtxos(fundingUtxos('p2wpkh', values), 'p2wpkh', FEE_RATE);
    expect(selected).toHaveLength(MAX_DEPOSIT_INPUTS);
    expect(selected.map(u => u.value)).not.toContain(20_000n);
    await expect(build('p2wpkh', values, 20_000n * BigInt(MAX_DEPOSIT_INPUTS))).rejects.toThrow(
      /not enough spendable BTC/,
    );
  });

  it('stops at a changeless single input instead of adding another that only raises the fee', async () => {
    // 20,500 sat covers 20,000 changelessly (leftover under dust folds into the fee); the second coin must be left out.
    const { built } = await build('p2wpkh', [20_500n, 20_300n], 20_000n);
    expect(built.inputs.map(u => u.value)).toEqual([20_500n]);
    expect(built.change).toBe(0n);
  });

  it('gives a leftover too small for change to the fee instead of adding an input', async () => {
    // At 2 sat/vB a 20,900 sat coin leaves about 600 after the fee: over dust, but not once a change output is paid for.
    const { built } = await build('p2wpkh', [20_900n, 20_300n], 20_000n);
    expect(built.inputs.map(u => u.value)).toEqual([20_900n]);
    expect(built.fee).toBe(900n);
  });

  it('skips a UTXO worth less than its own input fee at a high fee rate', async () => {
    const utxos: BitcoinUtxo[] = [
      { txid: 'a'.repeat(64), vout: 0, value: 12_000n },
      { txid: 'b'.repeat(64), vout: 0, value: 60_000n },
    ];
    // A P2PKH input is ~148 vB; at 100 sat/vB it costs ~14,800 sat, so the 12,000 sat coin is uneconomic.
    expect(selectableBitcoinUtxos(utxos, 'p2pkh', 100).map(u => u.value)).toEqual([60_000n]);
  });

  it('spendableBitcoinBalance sums only the coins a deposit could select', async () => {
    const utxos: BitcoinUtxo[] = [546n, MIN_SPENDABLE_UTXO_SAT.p2wpkh, 30_000n, 40_000n].map((value, vout) => ({
      txid: vout.toString(16).padStart(64, '0'),
      vout,
      value,
    }));
    expect(spendableBitcoinBalance(utxos, 'p2wpkh', 2)).toBe(70_000n);
  });

  it('refuses a deposit under dust', async () => {
    await expect(build('p2wpkh', [50_000n], BITCOIN_DUST_SATS - 1n)).rejects.toThrow(/dust/);
  });

  it('refuses a Taproot deposit without the internal key', async () => {
    const owner = parseBitcoinAddress(addressOf('p2tr'));
    await expect(
      buildBitcoinDeposit({
        owner,
        utxos: fundingUtxos('p2tr', [50_000n]),
        reserveScript: RESERVE,
        amount: 20_000n,
        memo: MEMO,
        feeRate: FEE_RATE,
      }),
    ).rejects.toThrow(/internal key/);
  });

  it('refuses a legacy input whose previous transaction does not match', async () => {
    const owner = parseBitcoinAddress(addressOf('p2pkh'));
    const [utxo] = fundingUtxos('p2pkh', [50_000n]);
    if (!utxo) throw new Error('no utxo');
    await expect(
      buildBitcoinDeposit({
        owner,
        utxos: [{ ...utxo, value: 49_999n }],
        reserveScript: RESERVE,
        amount: 20_000n,
        memo: MEMO,
        feeRate: FEE_RATE,
      }),
    ).rejects.toThrow(/does not match/);
  });
});

describe('toSignedBitcoinTransaction', () => {
  it.each([
    ['a raw transaction', (tx: Transaction, _p: Psbt) => tx.toHex()],
    ['a finalized PSBT in hex', (_tx: Transaction, p: Psbt) => p.toHex()],
    ['a finalized PSBT in base64', (_tx: Transaction, p: Psbt) => p.toBase64()],
  ])('reads %s', async (_label, encode) => {
    const { built } = await build('p2wpkh', [50_000n], 20_000n);
    const tx = sign(built.psbt, 'p2wpkh');
    expect((await toSignedBitcoinTransaction(encode(tx, built.psbt))).getId()).toBe(tx.getId());
  });

  it('finalizes a signed but unfinalized PSBT', async () => {
    const { built } = await build('p2tr', [50_000n], 20_000n);
    built.psbt.signAllInputs(taprootKey);
    const tx = await toSignedBitcoinTransaction(built.psbt.toBase64());
    expect(tx.ins[0]?.witness).toHaveLength(1);
  });
});

describe('readSignedBitcoinTx', () => {
  it.each([
    ['a raw transaction', (tx: Transaction, _p: Psbt) => tx.toHex()],
    ['a raw transaction with 0x', (tx: Transaction, _p: Psbt) => `0x${tx.toHex()}`],
    ['a signed PSBT in hex', (_tx: Transaction, p: Psbt) => p.toHex()],
    ['a signed PSBT in base64', (_tx: Transaction, p: Psbt) => p.toBase64()],
  ])('reads %s', async (_label, encode) => {
    const { built } = await build('p2wpkh', [50_000n], 20_000n);
    const tx = sign(built.psbt, 'p2wpkh');
    expect(await readSignedBitcoinTx(encode(tx, built.psbt))).toEqual({ txHash: tx.getId(), rawTx: tx.toHex() });
  });

  it.each(['p2pkh', 'p2tr'] as const)('reads a signed %s deposit', async kind => {
    const { built } = await build(kind, [50_000n], 20_000n);
    const tx = sign(built.psbt, kind);
    expect((await readSignedBitcoinTx(tx.toHex())).txHash).toBe(tx.getId());
  });

  it('refuses anything not fully signed', async () => {
    const { built } = await build('p2wpkh', [30_000n, 30_000n], 40_000n);
    await expect(readSignedBitcoinTx(built.psbt.toBase64())).rejects.toThrow();
    const unsigned = sign(built.psbt.clone(), 'p2wpkh');
    unsigned.ins[1]?.witness.splice(0);
    await expect(readSignedBitcoinTx(unsigned.toHex())).rejects.toThrow(/not fully signed/);
    await expect(readSignedBitcoinTx('not a transaction')).rejects.toThrow();
  });
});

describe('assertBitcoinDeposit — inputs', () => {
  it('refuses a transaction missing one of the built inputs', async () => {
    const { owner, built } = await build('p2wpkh', [30_000n, 30_000n], 40_000n);
    const tx = sign(built.psbt, 'p2wpkh');
    tx.ins.pop();
    await expect(
      assertBitcoinDeposit(tx, built, { owner, reserveScript: RESERVE, amount: 40_000n, memo: MEMO }),
    ).rejects.toThrow(/1 inputs, built 2/);
  });

  it('refuses an input signed by a key other than the sender', async () => {
    const { owner, built } = await build('p2wpkh', [50_000n], 20_000n);
    const tx = sign(built.psbt, 'p2wpkh');
    const witness = tx.ins[0]?.witness;
    if (witness) witness[1] = new KeyPair(Buffer.from('22'.repeat(32), 'hex'), networks.bitcoin).publicKey;
    await expect(
      assertBitcoinDeposit(tx, built, { owner, reserveScript: RESERVE, amount: 20_000n, memo: MEMO }),
    ).rejects.toThrow(/foreign key/);
  });

  it('refuses an uncompressed legacy key in both signing paths, since no withdraw signature can match it', async () => {
    const publicKey = Buffer.from(secp256k1.getPublicKey(PRIV, false));
    const { address } = payments.p2pkh({ pubkey: publicKey, network: networks.bitcoin });
    const { owner, built } = await build('p2pkh', [50_000n], 20_000n, address);
    built.psbt.signAllInputs({ publicKey, sign: hash => KEY.sign(hash) });
    const tx = await toSignedBitcoinTransaction(built.psbt.toBase64());
    await expect(
      assertBitcoinDeposit(tx, built, { owner, reserveScript: RESERVE, amount: 20_000n, memo: MEMO }),
    ).rejects.toThrow(/uncompressed public key/);
    await expect(readSignedBitcoinTx(tx.toHex())).rejects.toThrow(/uncompressed public key/);
  });
});

describe('assertBitcoinDeposit — sighash', () => {
  it('refuses a P2WPKH input signed SIGHASH_NONE, which would skip the payload hook', async () => {
    const { owner, built } = await build('p2wpkh', [50_000n], 20_000n);
    built.psbt.updateInput(0, { sighashType: Transaction.SIGHASH_NONE });
    built.psbt.signAllInputs(KEY, [Transaction.SIGHASH_NONE]);
    built.psbt.finalizeAllInputs();
    const tx = built.psbt.extractTransaction();
    await expect(
      assertBitcoinDeposit(tx, built, { owner, reserveScript: RESERVE, amount: 20_000n, memo: MEMO }),
    ).rejects.toThrow(/sighash is not ALL/);
  });

  it('builds the memo script from a 32-byte hash only', async () => {
    expect(() => bitcoinMemoScript('0x1234')).toThrow(/32 bytes/);
  });
});
