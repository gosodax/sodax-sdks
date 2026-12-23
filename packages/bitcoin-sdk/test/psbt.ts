import type * as BitcoinJs from 'bitcoinjs-lib';

/** Signs a transaction that spends one output of `payment`, with the PSBT code of the given bitcoinjs-lib. */
export function signPsbt(
  { Psbt, Transaction, opcodes, script }: typeof BitcoinJs,
  signer: BitcoinJs.Signer,
  payment: BitcoinJs.Payment,
): { signed: string; transaction: string } {
  const { output, network, internalPubkey, redeem } = payment;
  const { OP_RETURN, OP_12 } = opcodes;
  if (!output || !network || OP_RETURN === undefined || OP_12 === undefined) throw new Error('incomplete payment');

  const previous = new Transaction();
  previous.addInput(Buffer.alloc(32, 1), 0);
  previous.addOutput(output, 100_000);

  const psbt = new Psbt({ network });
  psbt.addInput({
    hash: previous.getId(),
    index: 0,
    ...(payment.name === 'p2pkh'
      ? { nonWitnessUtxo: previous.toBuffer() }
      : { witnessUtxo: { script: output, value: 100_000 } }),
    ...(redeem?.output && { redeemScript: redeem.output }),
    ...(internalPubkey && { tapInternalKey: internalPubkey }),
  });
  psbt.addOutput({ script: output, value: 90_000 });
  psbt.addOutput({ script: script.compile([OP_RETURN, OP_12, Buffer.from('sodax')]), value: 0 });
  psbt.signAllInputs(signer);
  const signed = psbt.toBase64();
  psbt.finalizeAllInputs();
  return { signed, transaction: psbt.extractTransaction().toHex() };
}
