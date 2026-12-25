// Builds and checks a Bitcoin MPC-relay deposit: the reserve payment at output 0, one `6a20<memo>` OP_RETURN, change only
// back to the sender. The relay runs the payload only when every input is the sender's own SIGHASH_ALL(-equivalent) spend.
import { Buffer } from 'buffer';
import { hash160, networks } from '@sodax/bitcoin-sdk';
import { BITCOIN_DUST_SATS } from '@sodax/types';
import type { Psbt, Transaction } from 'bitcoinjs-lib';
import { hexToBytes, type Hex } from 'viem';
import type { BitcoinAddressKind, ParsedBitcoinAddress } from '../../delivery/bitcoin.js';

// UTXOs at or below this are left alone: they may carry an inscription, which a deposit would hand to the reserve at
// output 0. Taproot, where wallets keep inscriptions, uses `ord`'s default 10,000 sat postage; the others stay low so
// ordinary small coins remain spendable. An inscription in a larger UTXO cannot be told apart here and is not
// protected — callers holding one must deposit from an address that does not hold it.
export const MIN_SPENDABLE_UTXO_SAT: Record<BitcoinAddressKind, bigint> = {
  p2pkh: 1_000n,
  p2wpkh: 1_000n,
  p2tr: 10_000n,
};
/** At most this many inputs, so a wallet full of dust cannot build an oversized deposit. */
export const MAX_DEPOSIT_INPUTS = 50;

const SIGHASH_ALL = 0x01;
const PSBT_MAGIC_HEX = '70736274ff';
const PSBT_MAGIC_BASE64 = 'cHNidP';

const INPUT_VBYTES: Record<BitcoinAddressKind, number> = { p2pkh: 148, p2wpkh: 68, p2tr: 57.5 };
const OUTPUT_VBYTES: Record<BitcoinAddressKind, number> = { p2pkh: 34, p2wpkh: 31, p2tr: 43 };
const RESERVE_OUTPUT_VBYTES = 31;
const MEMO_OUTPUT_VBYTES = 43;

export type BitcoinUtxo = {
  txid: string;
  vout: number;
  value: bigint;
  /** Required for a P2PKH (legacy) input: the full previous transaction. */
  prevTxHex?: string;
};

/** Upper estimate of a deposit's virtual size. */
export function bitcoinDepositVsize(kind: BitcoinAddressKind, inputs: number, withChange: boolean): number {
  const overhead = kind === 'p2pkh' ? 10 : 10.5;
  const outputs = RESERVE_OUTPUT_VBYTES + MEMO_OUTPUT_VBYTES + (withChange ? OUTPUT_VBYTES[kind] : 0);
  return Math.ceil(overhead + INPUT_VBYTES[kind] * inputs + outputs);
}

/** Fee (sats) of a deposit of that shape at `feeRate` sat/vB. */
export function bitcoinDepositFee(
  kind: BitcoinAddressKind,
  inputs: number,
  withChange: boolean,
  feeRate: number,
): bigint {
  return BigInt(Math.ceil(bitcoinDepositVsize(kind, inputs, withChange) * feeRate));
}

export function bitcoinMemoScript(memo: Hex): Uint8Array {
  const bytes = hexToBytes(memo);
  if (bytes.length !== 32) throw new Error(`[bitcoin] memo ${memo} is not 32 bytes`);
  return Uint8Array.from([0x6a, 0x20, ...bytes]);
}

/**
 * The UTXOs a deposit may spend, largest first: confirmed coins over the inscription floor that are also worth more than
 * their own input fee, capped at {@link MAX_DEPOSIT_INPUTS}. Selection and the spendable-balance read share this so a
 * "max" amount can never exceed what a deposit will actually spend.
 */
export function selectableBitcoinUtxos(
  utxos: readonly BitcoinUtxo[],
  kind: BitcoinAddressKind,
  feeRate: number,
): BitcoinUtxo[] {
  const inputFee = BigInt(Math.ceil(INPUT_VBYTES[kind] * feeRate));
  return utxos
    .filter(u => u.value > MIN_SPENDABLE_UTXO_SAT[kind] && u.value > inputFee)
    .sort((a, b) => (b.value === a.value ? 0 : b.value > a.value ? 1 : -1))
    .slice(0, MAX_DEPOSIT_INPUTS);
}

/** Most a single deposit could spend from these UTXOs before fees: the selectable set, summed. */
export function spendableBitcoinBalance(
  utxos: readonly BitcoinUtxo[],
  kind: BitcoinAddressKind,
  feeRate: number,
): bigint {
  return selectableBitcoinUtxos(utxos, kind, feeRate).reduce((sum, u) => sum + u.value, 0n);
}

export type SelectedBitcoinInputs = {
  inputs: BitcoinUtxo[];
  fee: bigint;
  change: bigint;
};

export type BuiltBitcoinDeposit = SelectedBitcoinInputs & { psbt: Psbt };

/**
 * Largest-first coin selection, no network access: the fewest selectable UTXOs that cover the amount and the fee. What is
 * left over goes back as change, or to the fee when it would not cover a change output above dust. A legacy (P2PKH)
 * owner's chosen inputs still need their `prevTxHex` fetched before {@link buildBitcoinDepositPsbt}. Throws when the
 * UTXOs cannot cover amount + fee.
 */
export function selectBitcoinInputs(params: {
  owner: ParsedBitcoinAddress;
  utxos: readonly BitcoinUtxo[];
  amount: bigint;
  feeRate: number;
}): SelectedBitcoinInputs {
  const { owner, amount, feeRate } = params;
  if (amount < BITCOIN_DUST_SATS)
    throw new Error(`deposit of ${amount} sat is under the ${BITCOIN_DUST_SATS} sat dust floor`);
  const feeFor = (n: number, withChange: boolean) => bitcoinDepositFee(owner.kind, n, withChange, feeRate);

  const inputs: BitcoinUtxo[] = [];
  let inSum = 0n;
  for (const utxo of selectableBitcoinUtxos(params.utxos, owner.kind, feeRate)) {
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
export async function buildBitcoinDepositPsbt(params: {
  owner: ParsedBitcoinAddress;
  /** x-only internal key; required for a Taproot owner so the wallet can sign the key path. */
  tapInternalKey?: Uint8Array;
  selected: SelectedBitcoinInputs;
  reserveScript: Uint8Array;
  amount: bigint;
  memo: Hex;
}): Promise<BuiltBitcoinDeposit> {
  const { owner, tapInternalKey, selected, reserveScript, amount, memo } = params;
  if (owner.kind === 'p2tr' && tapInternalKey?.length !== 32) {
    throw new Error('a Taproot deposit needs the wallet x-only internal key');
  }
  const { inputs, change } = selected;
  const { Psbt, Transaction } = await import('bitcoinjs-lib');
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
  psbt.addOutput({ script: Buffer.from(bitcoinMemoScript(memo)), value: 0 });
  if (change > 0n) psbt.addOutput({ script: Buffer.from(owner.script), value: Number(change) });
  return { ...selected, psbt };
}

/** A wallet's signing result as a raw transaction: wallets return a raw tx, or a PSBT (hex or base64, maybe finalized). */
export async function toSignedBitcoinTransaction(walletResult: string): Promise<Transaction> {
  const { Psbt, Transaction } = await import('bitcoinjs-lib');
  const trimmed = walletResult.trim();
  const isHexPsbt = trimmed.toLowerCase().startsWith(PSBT_MAGIC_HEX);
  if (!isHexPsbt && !trimmed.startsWith(PSBT_MAGIC_BASE64)) return Transaction.fromHex(trimmed);
  const psbt = Psbt.fromBuffer(Buffer.from(trimmed, isHexPsbt ? 'hex' : 'base64'), { network: networks.bitcoin });
  try {
    psbt.finalizeAllInputs();
  } catch {
    // The wallet finalized the inputs already.
  }
  return psbt.extractTransaction();
}

/**
 * Reads what a Bitcoin wallet returned for the `psbt` of a raw deposit: a raw transaction in hex, or a signed PSBT in hex
 * or Base64. Save both fields before broadcasting `rawTx`, so a retry sends the same transaction. Throws when an input is
 * unsigned or uses an uncompressed key.
 */
export async function readSignedBitcoinTx(signed: string): Promise<{ txHash: string; rawTx: string }> {
  const tx = await toSignedBitcoinTransaction(signed.trim().replace(/^0x/i, ''));
  if (tx.ins.length === 0 || tx.ins.some(input => input.script.length === 0 && input.witness.length === 0)) {
    throw new Error('The Bitcoin transaction is not fully signed');
  }
  for (const input of tx.ins) {
    // Legacy inputs only: a node refuses an uncompressed key in a SegWit one.
    const [, pubkey] = await legacyInputPushes(input);
    if (pubkey) assertCompressedKey(pubkey);
  }
  return { txHash: tx.getId(), rawTx: tx.toHex() };
}

/** The data a legacy input pushes: the signature, then the public key. */
async function legacyInputPushes(input: Transaction['ins'][number]): Promise<Buffer[]> {
  const { script } = await import('bitcoinjs-lib');
  return (script.decompile(input.script) ?? []).filter(chunk => Buffer.isBuffer(chunk));
}

const isSighashAll = (sig: Uint8Array): boolean => sig[sig.length - 1] === SIGHASH_ALL;

/** The relay takes withdraw signatures from compressed keys only, so BTC deposited with another key could not come back. */
function assertCompressedKey(pubkey: Uint8Array): void {
  if (pubkey.length === 33) return;
  throw new Error(
    '[bitcoin] an address with an uncompressed public key cannot own Bitcoin funds: move the BTC to a bc1q… or bc1p… address first',
  );
}

/** The sender's spend of one input, signed SIGHASH_ALL (or Taproot default): the relay's condition for running the payload. */
async function assertOwnerSpend(tx: Transaction, index: number, owner: ParsedBitcoinAddress): Promise<void> {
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
  const [sig, pubkey] = owner.kind === 'p2wpkh' ? input.witness : await legacyInputPushes(input);
  if (!Buffer.isBuffer(sig) || !Buffer.isBuffer(pubkey)) fail('expected a signature and a public key');
  if (!isSighashAll(sig)) fail('sighash is not ALL');
  if (!hash160(pubkey).equals(Buffer.from(owner.identity))) fail('foreign key');
  assertCompressedKey(pubkey);
}

/**
 * Re-checks the signed transaction against what was built, before broadcast: same inputs, the reserve paid `amount` at
 * output 0, exactly one memo, change only to the sender, the expected fee, and owner SIGHASH_ALL spends.
 */
export async function assertBitcoinDeposit(
  tx: Transaction,
  built: BuiltBitcoinDeposit,
  expected: { owner: ParsedBitcoinAddress; reserveScript: Uint8Array; amount: bigint; memo: Hex },
): Promise<void> {
  const { owner, reserveScript, amount, memo } = expected;
  const fail = (why: string): never => {
    throw new Error(`[bitcoin] signed deposit does not match what was built: ${why}`);
  };
  if (tx.ins.length !== built.inputs.length) fail(`${tx.ins.length} inputs, built ${built.inputs.length}`);
  for (const [i, input] of tx.ins.entries()) {
    const want = built.inputs[i];
    const txid = Buffer.from(input.hash).reverse().toString('hex');
    if (!want || txid !== want.txid || input.index !== want.vout) fail(`input ${i} is not ${want?.txid}:${want?.vout}`);
    await assertOwnerSpend(tx, i, owner);
  }
  const reserve = Buffer.from(reserveScript);
  const memoScript = Buffer.from(bitcoinMemoScript(memo));
  const [first] = tx.outs;
  if (!first || !first.script.equals(reserve) || BigInt(first.value) !== amount)
    fail('output 0 does not pay the reserve');
  if (tx.outs.filter(o => o.script.equals(reserve)).length !== 1) fail('more than one reserve output');
  const opReturns = tx.outs.filter(o => o.script[0] === 0x6a);
  if (opReturns.length !== 1 || !opReturns[0]?.script.equals(memoScript)) fail('the memo output is missing or altered');
  const owned = Buffer.from(owner.script);
  if (tx.outs.some(o => !o.script.equals(reserve) && o.script[0] !== 0x6a && !o.script.equals(owned))) {
    fail('an output pays a script other than the reserve or the sender');
  }
  const inSum = built.inputs.reduce((s, u) => s + u.value, 0n);
  const outSum = tx.outs.reduce((s, o) => s + BigInt(o.value), 0n);
  if (inSum - outSum !== built.fee) fail(`fee is ${inSum - outSum} sat, built ${built.fee}`);
}
