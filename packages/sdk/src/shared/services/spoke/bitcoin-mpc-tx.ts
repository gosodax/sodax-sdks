// Builds and checks a Bitcoin MPC-relay deposit: the reserve payment at output 0, one `6a20<memo>` OP_RETURN, change only
// back to the sender. The relay runs the payload only when every input is the sender's own SIGHASH_ALL(-equivalent) spend.
import * as ecc from '@bitcoinerlab/secp256k1';
import { BITCOIN_DUST_SATS } from '@sodax/types';
import { crypto as btcCrypto, initEccLib, networks, Psbt, script, Transaction } from 'bitcoinjs-lib';
import { hexToBytes, type Hex } from 'viem';
import { normalizePsbtToBase64 } from '../../entities/btc/btc-utils.js';
import { MAX_FEE_RATE_SAT_VB } from './bitcoin-mpc-esplora.js';
import {
  parseBitcoinMpcOwnerScript,
  type BitcoinMpcAddressKind,
  type ParsedBitcoinMpcAddress,
} from './bitcoin-mpc-utils.js';

initEccLib(ecc);

// UTXOs at or below this are left alone: they may carry an inscription, which a deposit would hand to the reserve at
// output 0. Taproot, where wallets keep inscriptions, uses `ord`'s default 10,000 sat postage; the others stay low so
// ordinary small coins remain spendable. An inscription in a larger UTXO cannot be told apart here and is not
// protected — callers holding one must deposit from an address that does not hold it.
export const MIN_SPENDABLE_UTXO_SAT: Record<BitcoinMpcAddressKind, bigint> = {
  p2pkh: 1_000n,
  p2wpkh: 1_000n,
  p2tr: 10_000n,
};
/** At most this many inputs, so a wallet full of dust cannot build an oversized deposit. */
export const MAX_DEPOSIT_INPUTS = 50;

const PSBT_MAGIC_HEX = '70736274ff';

const INPUT_VBYTES: Record<BitcoinMpcAddressKind, number> = { p2pkh: 148, p2wpkh: 68, p2tr: 57.75 };
const OUTPUT_VBYTES: Record<BitcoinMpcAddressKind, number> = { p2pkh: 34, p2wpkh: 31, p2tr: 43 };
const RESERVE_OUTPUT_VBYTES = 31;
const MEMO_OUTPUT_VBYTES = 43;

export type BitcoinMpcUtxo = {
  txid: string;
  vout: number;
  value: bigint;
  /** Required for a P2PKH (legacy) input: the full previous transaction. */
  prevTxHex?: string;
};

/** Upper estimate of a deposit's virtual size. */
export function bitcoinMpcDepositVsize(kind: BitcoinMpcAddressKind, inputs: number, withChange: boolean): number {
  const overhead = kind === 'p2pkh' ? 10 : 10.5;
  const outputs = RESERVE_OUTPUT_VBYTES + MEMO_OUTPUT_VBYTES + (withChange ? OUTPUT_VBYTES[kind] : 0);
  return Math.ceil(overhead + INPUT_VBYTES[kind] * inputs + outputs);
}

/** Fee (sats) of a deposit of that shape at `feeRate` sat/vB. */
export function bitcoinMpcDepositFee(
  kind: BitcoinMpcAddressKind,
  inputs: number,
  withChange: boolean,
  feeRate: number,
): bigint {
  return BigInt(Math.ceil(bitcoinMpcDepositVsize(kind, inputs, withChange) * feeRate));
}

export function bitcoinMpcMemoScript(memo: Hex): Uint8Array {
  const bytes = hexToBytes(memo);
  if (bytes.length !== 32) throw new Error(`[bitcoin-mpc] memo ${memo} is not 32 bytes`);
  return Uint8Array.from([0x6a, 0x20, ...bytes]);
}

/**
 * The UTXOs a deposit may spend, largest first: confirmed coins over the inscription floor that are also worth more than
 * their own input fee, capped at {@link MAX_DEPOSIT_INPUTS}. Selection and the balance reads share this, so a balance
 * never counts a coin a deposit would leave out.
 */
export function selectableBitcoinMpcUtxos(
  utxos: readonly BitcoinMpcUtxo[],
  kind: BitcoinMpcAddressKind,
  feeRate: number,
): BitcoinMpcUtxo[] {
  const inputFee = BigInt(Math.ceil(INPUT_VBYTES[kind] * feeRate));
  return utxos
    .filter(u => u.value > MIN_SPENDABLE_UTXO_SAT[kind] && u.value > inputFee)
    .sort((a, b) => (b.value === a.value ? 0 : b.value > a.value ? 1 : -1))
    .slice(0, MAX_DEPOSIT_INPUTS);
}

/** Most a single deposit could spend from these UTXOs before fees: the selectable set, summed. */
export function spendableBitcoinMpcBalance(
  utxos: readonly BitcoinMpcUtxo[],
  kind: BitcoinMpcAddressKind,
  feeRate: number,
): bigint {
  return selectableBitcoinMpcUtxos(utxos, kind, feeRate).reduce((sum, u) => sum + u.value, 0n);
}

/** Most a single deposit could send from these UTXOs after its fee; `0n` when that is under the dust floor. */
export function maxBitcoinMpcDepositAmount(
  utxos: readonly BitcoinMpcUtxo[],
  kind: BitcoinMpcAddressKind,
  feeRate: number,
): bigint {
  const inputs = selectableBitcoinMpcUtxos(utxos, kind, feeRate).length;
  const amount = spendableBitcoinMpcBalance(utxos, kind, feeRate) - bitcoinMpcDepositFee(kind, inputs, false, feeRate);
  return amount < BITCOIN_DUST_SATS ? 0n : amount;
}

export type SelectedBitcoinMpcInputs = {
  inputs: BitcoinMpcUtxo[];
  fee: bigint;
  change: bigint;
};

export type BuiltBitcoinMpcDeposit = SelectedBitcoinMpcInputs & { psbt: Psbt };

/**
 * Largest-first coin selection, no network access: the fewest selectable UTXOs that cover the amount and the fee. What is
 * left over goes back as change, or to the fee when it would not cover a change output above dust. A legacy (P2PKH)
 * owner's chosen inputs still need their `prevTxHex` fetched before {@link buildBitcoinMpcDepositPsbt}. Throws when the
 * UTXOs cannot cover amount + fee.
 */
export function selectBitcoinMpcInputs(params: {
  owner: ParsedBitcoinMpcAddress;
  utxos: readonly BitcoinMpcUtxo[];
  amount: bigint;
  feeRate: number;
}): SelectedBitcoinMpcInputs {
  const { owner, amount, feeRate } = params;
  if (amount < BITCOIN_DUST_SATS)
    throw new Error(`deposit of ${amount} sat is under the ${BITCOIN_DUST_SATS} sat dust floor`);
  const feeFor = (n: number, withChange: boolean) => bitcoinMpcDepositFee(owner.kind, n, withChange, feeRate);

  const inputs: BitcoinMpcUtxo[] = [];
  let inSum = 0n;
  for (const utxo of selectableBitcoinMpcUtxos(params.utxos, owner.kind, feeRate)) {
    inputs.push(utxo);
    inSum += utxo.value;
    if (inSum >= amount + feeFor(inputs.length, false)) break;
  }
  let fee = feeFor(inputs.length, true);
  let change = inSum - amount - fee;
  if (change < BITCOIN_DUST_SATS) {
    fee = feeFor(inputs.length, false);
    if (inSum < amount + fee) {
      throw new Error(`not enough spendable BTC: have ${inSum} sat in ${inputs.length} UTXO(s), need ${amount + fee}`);
    }
    fee = inSum - amount;
    change = 0n;
  }
  return { inputs, fee, change };
}

/** Builds the deposit PSBT from already-selected inputs; a legacy (P2PKH) owner's inputs must carry `prevTxHex`. */
export function buildBitcoinMpcDepositPsbt(params: {
  owner: ParsedBitcoinMpcAddress;
  /** x-only internal key; required for a Taproot owner so the wallet can sign the key path. */
  tapInternalKey?: Uint8Array;
  selected: SelectedBitcoinMpcInputs;
  reserveScript: Uint8Array;
  amount: bigint;
  memo: Hex;
}): BuiltBitcoinMpcDeposit {
  const { owner, tapInternalKey, selected, reserveScript, amount, memo } = params;
  if (owner.kind === 'p2tr' && tapInternalKey?.length !== 32) {
    throw new Error('a Taproot deposit needs the wallet x-only internal key');
  }
  const { inputs, change } = selected;
  const psbt = new Psbt({ network: networks.bitcoin });
  for (const utxo of inputs) {
    if (owner.kind === 'p2pkh') {
      if (!utxo.prevTxHex) throw new Error(`legacy input ${utxo.txid}:${utxo.vout} needs its previous transaction`);
      const prev = Transaction.fromHex(utxo.prevTxHex);
      const out = prev.outs[utxo.vout];
      if (
        prev.getId() !== utxo.txid ||
        !out ||
        BigInt(out.value) !== utxo.value ||
        !Buffer.from(owner.script).equals(out.script)
      ) {
        throw new Error(`previous transaction does not match input ${utxo.txid}:${utxo.vout}`);
      }
      psbt.addInput({ hash: utxo.txid, index: utxo.vout, nonWitnessUtxo: Buffer.from(utxo.prevTxHex, 'hex') });
      continue;
    }
    psbt.addInput({
      hash: utxo.txid,
      index: utxo.vout,
      witnessUtxo: { script: Buffer.from(owner.script), value: Number(utxo.value) },
      ...(owner.kind === 'p2tr' && tapInternalKey ? { tapInternalKey: Buffer.from(tapInternalKey) } : {}),
    });
  }
  psbt.addOutput({ script: Buffer.from(reserveScript), value: Number(amount) });
  psbt.addOutput({ script: Buffer.from(bitcoinMpcMemoScript(memo)), value: 0 });
  if (change > 0n) psbt.addOutput({ script: Buffer.from(owner.script), value: Number(change) });
  return { ...selected, psbt };
}

/** A wallet's signing result as a raw transaction: wallets return a raw tx, or a PSBT (hex or base64, maybe finalized). */
export function toSignedBitcoinTransaction(walletResult: string): Transaction {
  const trimmed = walletResult.trim();
  const isPsbt = trimmed.toLowerCase().startsWith(PSBT_MAGIC_HEX) || trimmed.startsWith('cHNidP');
  if (!isPsbt) return Transaction.fromHex(trimmed);
  const psbt = Psbt.fromBase64(normalizePsbtToBase64(trimmed), { network: networks.bitcoin });
  try {
    psbt.finalizeAllInputs();
  } catch {
    // The wallet finalized the inputs already.
  }
  return psbt.extractTransaction();
}

/** The transaction with every signature removed, as a PSBT stores it. */
function withoutSignatures(tx: Transaction): string {
  const bare = tx.clone();
  for (const input of bare.ins) {
    input.script = Buffer.alloc(0);
    input.witness = [];
  }
  return bare.toHex();
}

/**
 * Reads what a Bitcoin wallet returned for the `psbt` of a raw deposit: a raw transaction in hex, or a signed PSBT in hex
 * or Base64. `unsignedPsbt` is that same `psbt`, as you received it. Save both fields before broadcasting `rawTx`, so a
 * retry sends the same transaction. Throws when the wallet returned a different payment, or when an input is unsigned,
 * uses an uncompressed key, or is not signed `SIGHASH_ALL` by the sender (the relay would then keep the BTC without
 * running the swap, bridge or supply).
 */
export function readSignedBitcoinTx(signed: string, unsignedPsbt: string): { txHash: string; rawTx: string } {
  const tx = toSignedBitcoinTransaction(signed.trim().replace(/^0x/i, ''));
  assertSignedAsRequested(tx, readBitcoinPsbt(unsignedPsbt));
  return { txHash: tx.getId(), rawTx: tx.toHex() };
}

/** The coins a raw transaction spends. */
export const readSpentOutpoints = (rawTx: string): { txid: string; vout: number }[] =>
  Transaction.fromHex(rawTx).ins.map(({ hash, index }) => ({
    txid: Buffer.from(hash).reverse().toString('hex'),
    vout: index,
  }));

export const readBitcoinPsbt = (psbt: string): Psbt =>
  Psbt.fromBase64(normalizePsbtToBase64(psbt), { network: networks.bitcoin });

/**
 * The coin each PSBT input spends. A legacy signature does not cover the value of its coin, so only the previous
 * transaction, matched by its id, proves what goes to the miner. A SegWit signature is invalid when the value is wrong.
 */
function spentCoins(psbt: Psbt): { script: Buffer; value: number }[] {
  return psbt.txInputs.map(({ hash, index }, i) => {
    const { nonWitnessUtxo, witnessUtxo } = psbt.data.inputs[i] ?? {};
    const previous = nonWitnessUtxo && Transaction.fromBuffer(nonWitnessUtxo);
    if (previous && !previous.getHash().equals(hash)) {
      throw new Error(`[bitcoin-mpc] input ${i} of the PSBT carries another previous transaction`);
    }
    const spent = previous ? previous.outs[index] : witnessUtxo;
    if (!spent) throw new Error(`[bitcoin-mpc] input ${i} of the PSBT does not say which coin it spends`);
    if (!previous && parseBitcoinMpcOwnerScript(spent.script).kind === 'p2pkh') {
      throw new Error(`[bitcoin-mpc] legacy input ${i} of the PSBT needs its previous transaction`);
    }
    return spent;
  });
}

/** Refuses a signed transaction that is not exactly the requested one, with every input signed by its owner over all of it. */
export function assertSignedAsRequested(tx: Transaction, requested: Psbt): void {
  if (tx.ins.length === 0 || tx.ins.some(input => input.script.length === 0 && input.witness.length === 0)) {
    throw new Error('The Bitcoin transaction is not fully signed');
  }
  if (withoutSignatures(tx) !== requested.data.getTransaction().toString('hex')) {
    throw new Error('The wallet returned a different payment than the one it was asked to sign. Do not send it');
  }
  for (const [i, coin] of spentCoins(requested).entries()) {
    assertOwnerSpend(tx, i, parseBitcoinMpcOwnerScript(coin.script));
  }
}

const isSighashAll = (sig: Uint8Array): boolean => sig[sig.length - 1] === Transaction.SIGHASH_ALL;

/** The relay takes withdraw signatures from compressed keys only, so BTC deposited with another key could not come back. */
function assertCompressedKey(pubkey: Uint8Array): void {
  if (pubkey.length === 33) return;
  throw new Error(
    '[bitcoin-mpc] an address with an uncompressed public key cannot own MPC Bitcoin funds: move the BTC to a bc1q… or bc1p… address first',
  );
}

/** The sender's spend of one input, signed SIGHASH_ALL (or Taproot default): the relay's condition for running the payload. */
function assertOwnerSpend(tx: Transaction, index: number, owner: ParsedBitcoinMpcAddress): void {
  const input = tx.ins[index];
  if (!input) throw new Error(`input ${index} is missing`);
  const fail: (why: string) => never = why => {
    throw new Error(`input ${index} is not a SIGHASH_ALL spend by the sender: ${why}`);
  };
  if (owner.kind === 'p2tr') {
    const [sig] = input.witness;
    if (input.witness.length !== 1 || !sig) fail('expected one key-path signature');
    if (sig.length !== 64 && !(sig.length === 65 && isSighashAll(sig))) fail('sighash is not default or ALL');
    return;
  }
  const [sig, pubkey] =
    owner.kind === 'p2wpkh' ? input.witness : (script.decompile(input.script) ?? []).filter(x => Buffer.isBuffer(x));
  if (!Buffer.isBuffer(sig) || !Buffer.isBuffer(pubkey)) fail('expected a signature and a public key');
  if (!isSighashAll(sig)) fail('sighash is not ALL');
  if (!btcCrypto.hash160(pubkey).equals(Buffer.from(owner.identity))) fail('foreign key');
  assertCompressedKey(pubkey);
}

/**
 * Checks a deposit PSBT someone else built, before a wallet signs it: the reserve is paid `amount` at output 0, exactly
 * one empty-value `6a20<memo>` output, everything else is spent from and returned to the sender, and a sane miner fee.
 */
export function assertBitcoinMpcDepositPsbt(
  psbt: Psbt,
  expected: { owner: ParsedBitcoinMpcAddress; reserveScript: Uint8Array; amount: bigint },
): void {
  const fail = (why: string): never => {
    throw new Error(`[bitcoin-mpc] refusing to sign this payment: ${why}`);
  };
  const [first, ...rest] = psbt.txOutputs;
  if (!first?.script.equals(Buffer.from(expected.reserveScript))) fail('output 0 does not pay the SODAX reserve');
  if (BigInt(first?.value ?? 0) !== expected.amount) fail(`it pays ${first?.value} sat, not ${expected.amount} sat`);
  const owned = Buffer.from(expected.owner.script);
  const memos = rest.filter(o => !o.script.equals(owned));
  const [memo] = memos;
  if (memos.length !== 1 || memo?.script.length !== 34 || memo.script[0] !== 0x6a || memo.script[1] !== 0x20) {
    fail('besides the reserve and one memo, every output must return to the sender');
  }
  if (memo?.value !== 0) fail('the memo output must not carry BTC');
  const coins = spentCoins(psbt);
  if (coins.some(coin => !coin.script.equals(owned))) fail('it spends a coin of another address');
  const sum = (values: { value: number }[]) => values.reduce((total, { value }) => total + BigInt(value), 0n);
  const fee = sum(coins) - sum(psbt.txOutputs);
  // Change under dust goes to the fee, so the most an honest payment costs is that on top of the highest fee rate.
  const maxFee = bitcoinMpcDepositFee(expected.owner.kind, coins.length, true, MAX_FEE_RATE_SAT_VB) + BITCOIN_DUST_SATS;
  if (fee < 0n || fee > maxFee) fail(`its miner fee is ${fee} sat`);
}
