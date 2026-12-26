// Bitcoin over the MPC relay (relay id 322): a deposit pays the reserve with one `OP_RETURN 6a20<payloadHash>` output.
// Identity is the 20-byte P2WPKH program or the 32-byte Taproot output key; it reuses `IBitcoinWalletProvider`.

/** `to` is the reserve, `value` sats, `data` the OP_RETURN memo (payload hash, 64 bare lowercase hex characters). */
export type BitcoinMpcRawTransaction = {
  from: string;
  to: string;
  value: bigint;
  data: string;
  token: string;
  /** The unsigned payment, ready to sign: a Base64 PSBT over the sender's confirmed UTXOs at the current fee rate. */
  psbt: string;
};

export type BitcoinMpcReturnType<Raw extends boolean> = Raw extends true
  ? BitcoinMpcRawTransaction
  : Raw extends false
    ? string
    : BitcoinMpcRawTransaction | string;

/** Subset of an Esplora `/tx/:txid/status` the sdk reads. */
export type BitcoinMpcRawTransactionReceipt = {
  txid: string;
  confirmed: boolean;
  block_height?: number;
};

/** In sats, for a typical one-input deposit at the current fee rate. */
export type BitcoinMpcGasEstimate = {
  fee: bigint;
  feeRate: number;
};
