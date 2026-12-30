import * as ecc from '@bitcoinerlab/secp256k1';
import {
  type BitcoinMpcChainKey,
  type BitcoinMpcGasEstimate,
  type BitcoinMpcRawTransaction,
  type BitcoinMpcRawTransactionReceipt,
  type BitcoinMpcSpokeChainConfig,
  ChainKeys,
  getMpcRelayChainInfo,
  IndeterminateOutcomeError,
  type Result,
  type TxReturnType,
} from '@sodax/types';
import { initEccLib, networks, payments } from 'bitcoinjs-lib';
import { hexToBytes, isAddress, type Hex } from 'viem';
import type { ConfigService } from '../../config/ConfigService.js';
import type {
  DepositParams,
  EstimateGasParams,
  GetBalanceParams,
  GetBalancesParams,
  GetDepositParams,
  SendMessageParams,
  WaitForTxReceiptParams,
  WaitForTxReceiptReturnType,
} from '../../types/spoke-types.js';
import { pollUntil } from '../../utils/pollUntil.js';
import { resolveTimeoutMs } from '../../utils/resolveTimeoutMs.js';
import { retry } from '../../utils/shared-utils.js';
import {
  computePayloadHash,
  getDeposit,
  getDepositAddress,
  getWithdrawal,
  notify,
  submitFreshWithdrawWithBackoff,
  submitWithdraw,
  toDepositId,
  toHubReleaseId,
  waitForDeposit,
  waitForHubRelease,
  waitForWithdrawal,
  type DepositRecord,
  type HubRelease,
  type MpcRelaySettlement,
  type NotifyResponse,
  type WithdrawalRecord,
  type WithdrawalSettledOn,
} from '../mpcRelay/MpcRelayApiService.js';
import { waitWhileNotifying } from '../mpcRelay/waitWhileNotifying.js';
import { createBalanceCollector, settleWalletBalances, type WalletBalanceMap } from './balance-utils.js';
import { BitcoinBroadcastRejectedError, createEsploraClient, MAX_FEE_RATE_SAT_VB } from './bitcoin-mpc-esplora.js';
import {
  type BitcoinPaymentRequest,
  type JsonSafe,
  type ResumeBitcoinPaymentParams,
  type SavedBitcoinPayment,
  sendSavedPayment,
  signAndSavePayment,
  type SignBitcoinPaymentParams,
} from './bitcoin-mpc-payment.js';
import {
  assertBitcoinMpcDepositPsbt,
  assertSignedAsRequested,
  bitcoinMpcDepositFee,
  buildBitcoinMpcDepositPsbt,
  maxBitcoinMpcDepositAmount,
  readBitcoinPsbt,
  readSpentOutpoints,
  selectBitcoinMpcInputs,
  spendableBitcoinMpcBalance,
  toSignedBitcoinTransaction,
  type BitcoinMpcUtxo,
  type BuiltBitcoinMpcDeposit,
} from './bitcoin-mpc-tx.js';
import {
  bitcoinMpcIdentityBytes,
  bitcoinMpcSignText,
  isReceiveOnlyBitcoinMpcAddress,
  isTooLateToSendBitcoin,
  normalizeBitcoinMpcSignature,
  parseBitcoinMpcAddress,
  verifyBitcoinMpcSignature,
  type ParsedBitcoinMpcAddress,
} from './bitcoin-mpc-utils.js';
import { computeSignedMessageHash, randomWithdrawNonce } from './mpc-message.js';

initEccLib(ecc);

/** Floor over the caller's settlement timeout: the relay waits a confirmation, and a Bitcoin block can take an hour. */
const BITCOIN_SETTLEMENT_FLOOR_MS = 3_600_000;

/** How often to re-notify the relay while waiting; `/notify` is idempotent. */
const RENOTIFY_INTERVAL_MS = 60_000;

/** The reserve payment is built first, so the relay keys the deposit on output index 0. */
const DEPOSIT_OUTPUT_INDEX = 0;

/** A Bitcoin txid in the lowercase display form the verifier keys deposits on. */
const canonicalTxHash = (txHash: string): string => txHash.replace(/^0x/i, '').toLowerCase();

/** The x-only internal key of a Taproot owner, checked against the address. */
function taprootInternalKey(publicKey: string | undefined, owner: ParsedBitcoinMpcAddress): Uint8Array {
  if (!publicKey) {
    throw new Error(
      '[BitcoinMpcSpokeService.deposit] a Taproot deposit needs the wallet public key (getPublicKey, or srcPublicKey in raw mode)',
    );
  }
  const raw = hexToBytes(`0x${publicKey.replace(/^0x/i, '')}`);
  const xOnly = raw.length === 33 ? raw.subarray(1) : raw;
  const derived =
    xOnly.length === 32 && ecc.isXOnlyPoint(xOnly)
      ? payments.p2tr({ internalPubkey: Buffer.from(xOnly), network: networks.bitcoin })
      : undefined;
  if (!derived?.output || !derived.output.equals(Buffer.from(owner.script))) {
    throw new Error(
      '[BitcoinMpcSpokeService.deposit] the wallet public key does not derive the Taproot sender address',
    );
  }
  return xOnly;
}

/**
 * Bitcoin over the MPC relay (relay id 322). Deposits ride memo mode: the reserve at output 0 and one
 * `OP_RETURN 6a20<payloadHash>`, built here from the sender's confirmed UTXOs and only signed by the wallet. Withdrawals
 * are authorised by a BIP-322 (scheme 9) or BIP-137 (scheme 8) signature over `0x<messageHash>`.
 */
export class BitcoinMpcSpokeService implements MpcRelaySettlement {
  private readonly config: ConfigService;

  constructor(config: ConfigService) {
    this.config = config;
  }

  // Read live: `ConfigService` can swap in backend-fetched config after construction.
  private get chainConfig(): BitcoinMpcSpokeChainConfig {
    return this.config.getChainConfig(ChainKeys.BITCOIN_MPC_MAINNET);
  }

  private get relayApiUrl(): BitcoinMpcSpokeChainConfig['mpcRelayApiEndpoint'] {
    return this.chainConfig.mpcRelayApiEndpoint;
  }

  /** The relay's id for this chain (322). */
  private get chainId(): string {
    return getMpcRelayChainInfo(ChainKeys.BITCOIN_MPC_MAINNET).chainId.toString();
  }

  private get esplora() {
    return createEsploraClient(this.chainConfig.rpcUrl);
  }

  /**
   * Deposit BTC via the MPC relay. A failed notify after broadcast warns and still resolves to the txid; an uncertain
   * broadcast error throws {@link IndeterminateOutcomeError} carrying the txid, which must be settled, not resent.
   */
  public async deposit<R extends boolean = false>(
    params: DepositParams<BitcoinMpcChainKey, R>,
  ): Promise<TxReturnType<BitcoinMpcChainKey, R>> {
    const { srcAddress, token, amount, data, to } = params;
    if (token !== this.chainConfig.nativeToken) {
      throw new Error('[BitcoinMpcSpokeService.deposit] MPC Bitcoin deposits carry native BTC only');
    }
    if (amount <= 0n) throw new Error(`[BitcoinMpcSpokeService.deposit] amount must be positive, got ${amount} sat`);
    // Refuses P2SH, P2WSH and non-mainnet senders before any BTC moves.
    const owner = parseBitcoinMpcAddress(srcAddress);

    const addr = await getDepositAddress(this.relayApiUrl, srcAddress, this.chainId, data);
    if (!addr.ok) throw addr.error;
    if (addr.value.depositMethod !== 'memo') {
      throw new Error(
        `[BitcoinMpcSpokeService.deposit] relay returned a ${addr.value.depositMethod}-mode deposit, expected memo`,
      );
    }
    const { reserveAddress, memo, hubWallet } = addr.value;
    // The payment is irreversible, so the reserve is pinned: a tampered relay response must not redirect it.
    if (reserveAddress !== this.chainConfig.addresses.reserve) {
      throw new Error(
        `[BitcoinMpcSpokeService.deposit] relay reserve ${reserveAddress} is not the configured reserve ${this.chainConfig.addresses.reserve}; refusing to pay it`,
      );
    }
    // The relay derives the hub wallet from `srcAddress`, so `to` is an assertion, not an instruction.
    if (to.toLowerCase() !== hubWallet.toLowerCase()) {
      throw new Error(
        `[BitcoinMpcSpokeService.deposit] relay derives hub wallet ${hubWallet} for ${srcAddress}, but the deposit targets ${to}`,
      );
    }
    // Verifiers attest whatever payload the relay stored under the memo, so the memo must commit to our `data`.
    const expectedMemo = computePayloadHash(hubWallet, data);
    if (memo.toLowerCase() !== expectedMemo) {
      throw new Error(
        `[BitcoinMpcSpokeService.deposit] relay memo ${memo} does not commit to this deposit's payload (expected ${expectedMemo})`,
      );
    }

    const reserveScript = parseBitcoinMpcAddress(reserveAddress).script;
    const payment = { srcAddress, owner, reserveScript, amount, memo };

    if ('raw' in params && params.raw) {
      const tapInternalKey = owner.kind === 'p2tr' ? taprootInternalKey(params.srcPublicKey, owner) : undefined;
      const built = await this.buildDeposit({ ...payment, tapInternalKey });
      return {
        from: srcAddress,
        to: reserveAddress,
        value: amount,
        data: memo.slice(2).toLowerCase(),
        token,
        psbt: built.psbt.toBase64(),
      } satisfies BitcoinMpcRawTransaction as TxReturnType<BitcoinMpcChainKey, R>;
    }

    const { walletProvider } = params;
    const tapInternalKey =
      owner.kind === 'p2tr' ? taprootInternalKey(await walletProvider.getPublicKey?.(), owner) : undefined;
    const built = await this.buildDeposit({ ...payment, tapInternalKey });

    // finalize=true: a private-key Taproot wallet signs the key path only then; every wallet's result shape is accepted.
    const signed = toSignedBitcoinTransaction(await walletProvider.signTransaction(built.psbt.toBase64(), true));
    assertSignedAsRequested(signed, built.psbt);
    // The approval can come long after the deposit was built.
    if (params.deadline !== undefined && isTooLateToSendBitcoin(params.deadline)) {
      throw new Error(
        '[BitcoinMpcSpokeService.deposit] approved too close to the deadline, so no BTC was sent: start again with a new deadline',
      );
    }

    const txHash = signed.getId();
    await this.broadcastDeposit({ txHash, rawTx: signed.toHex() });
    return txHash satisfies string as TxReturnType<BitcoinMpcChainKey, R>;
  }

  /**
   * Throws unless `psbt`, the payment a SODAX API built, pays exactly `amount` sats from `srcAddress` to the SODAX reserve
   * and returns the rest to the sender. Call it before a wallet signs. {@link signPayment} does it for you.
   */
  public checkPayment({ psbt, srcAddress, amount }: BitcoinPaymentRequest): void {
    assertBitcoinMpcDepositPsbt(readBitcoinPsbt(psbt), {
      owner: parseBitcoinMpcAddress(srcAddress),
      reserveScript: parseBitcoinMpcAddress(this.chainConfig.addresses.reserve).script,
      amount,
    });
  }

  /**
   * Checks the payment, asks the user to sign it, and saves it. Nothing is sent: call {@link resumePayment} next. Refuses
   * while the store holds another payment.
   */
  public async signPayment<Order>(
    params: SignBitcoinPaymentParams<Order>,
  ): Promise<Result<SavedBitcoinPayment<JsonSafe<Order>>>> {
    try {
      this.checkPayment(params);
      return { ok: true, value: await signAndSavePayment(params) };
    } catch (error) {
      return { ok: false, error };
    }
  }

  /**
   * Sends the saved payment unless Bitcoin already has it, then submits it. Safe to repeat, and needs no wallet: call it
   * right after {@link signPayment}, and again after an error or a reload. The payment stays saved: clear it once SODAX
   * has finished with it, not before.
   */
  public async resumePayment<Order>({
    store,
    submit,
  }: ResumeBitcoinPaymentParams<Order>): Promise<Result<SavedBitcoinPayment<Order>>> {
    try {
      const payment = await sendSavedPayment(store, {
        isKnown: txHash => this.esplora.hasTx(txHash),
        isReplaced: signed => this.isReplaced(signed),
        broadcast: signed => this.broadcastDeposit(signed),
        notify: txHash => this.notifyRelay(txHash),
      });
      await submit(payment.order, payment.txHash);
      return { ok: true, value: payment };
    } catch (error) {
      return { ok: false, error };
    }
  }

  private async isReplaced({ txHash, rawTx }: { txHash: string; rawTx: string }): Promise<boolean> {
    for (const { txid, vout } of readSpentOutpoints(rawTx)) {
      const spender = await this.esplora.getConfirmedSpender(txid, vout);
      if (spender !== undefined && spender !== txHash) return true;
    }
    return false;
  }

  /**
   * Sends a signed deposit and tells the relay. Throws a plain error when the node refused it for good, and
   * {@link IndeterminateOutcomeError} when Bitcoin may have it.
   */
  private async broadcastDeposit({ txHash, rawTx }: { txHash: string; rawTx: string }): Promise<void> {
    let broadcastId: string;
    try {
      broadcastId = await this.esplora.broadcast(rawTx);
    } catch (error) {
      if (error instanceof BitcoinBroadcastRejectedError) {
        // This transaction can never confirm: do not notify the relay about a txid that will not exist.
        throw new Error(`[BitcoinMpcSpokeService.deposit] ${txHash}: ${error.message}`, { cause: error });
      }
      // The node may have accepted it before the error surfaced; notifying is harmless if it did not.
      await this.notifyRelay(txHash);
      throw new IndeterminateOutcomeError(`Settle txHash ${txHash} and do not send again.`, { cause: error, txHash });
    }
    if (broadcastId !== txHash) {
      throw new IndeterminateOutcomeError(
        `[BitcoinMpcSpokeService.deposit] node reported txid ${broadcastId}, but the signed tx is ${txHash}. Settle txHash ${txHash} and do not send again.`,
        { cause: undefined, txHash },
      );
    }
    await this.notifyRelay(txHash);
  }

  /** The BTC may be sent already, so a failed notify only warns: settle or submitMpcDeposit re-notifies it. */
  private async notifyRelay(txHash: string): Promise<void> {
    const notified = await this.submitDeposit(txHash);
    if (notified.ok) return;
    try {
      this.config.logger.warn(
        '[BitcoinMpcSpokeService] relay notify failed; settle or submitMpcDeposit re-notifies it',
        {
          txHash,
          error: notified.error,
        },
      );
    } catch {
      // A caller's logger must not replace the txid with its own error.
    }
  }

  /** The unsigned deposit over the sender's confirmed UTXOs, at the current fee rate. */
  private async buildDeposit(params: {
    srcAddress: string;
    owner: ParsedBitcoinMpcAddress;
    tapInternalKey?: Uint8Array;
    reserveScript: Uint8Array;
    amount: bigint;
    memo: Hex;
  }): Promise<BuiltBitcoinMpcDeposit> {
    const { srcAddress, owner, amount } = params;
    const esplora = this.esplora;
    const [utxos, feeRate] = await Promise.all([esplora.getUtxos(srcAddress), esplora.getFeeRate()]);
    // Unconfirmed coins are left alone, so a deposit never chains onto a transaction that may be replaced.
    const confirmed: BitcoinMpcUtxo[] = utxos.filter(u => u.confirmed);
    try {
      const selected = selectBitcoinMpcInputs({ owner, utxos: confirmed, amount, feeRate });
      // Fetch previous transactions only for the chosen legacy inputs, so one unrelated UTXO cannot block the deposit.
      if (owner.kind === 'p2pkh') {
        selected.inputs = await Promise.all(
          selected.inputs.map(async u => ({ ...u, prevTxHex: await esplora.getTxHex(u.txid) })),
        );
      }
      return buildBitcoinMpcDepositPsbt({ ...params, selected });
    } catch (error) {
      throw new Error(
        `[BitcoinMpcSpokeService.deposit] ${srcAddress}: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error },
      );
    }
  }

  /** Notify the relay of a broadcast deposit with retries; a failure keeps the txid, the only handle to re-notify. */
  public async submitDeposit(txHash: string): Promise<Result<void>> {
    const hash = canonicalTxHash(txHash);
    try {
      await this.retryNotify(() => notify(this.relayApiUrl, this.chainId, hash));
      return { ok: true, value: undefined };
    } catch (error) {
      return {
        ok: false,
        error: new Error(`mpc-relay: deposit ${hash} was not notified — re-notify this tx hash to settle it`, {
          cause: error,
        }),
      };
    }
  }

  /** `retry` reacts to a throw while `notify` reports failure in its Result, so rethrow it. */
  private async retryNotify(send: () => Promise<Result<NotifyResponse>>): Promise<void> {
    await retry(async () => {
      const res = await send();
      if (!res.ok) throw res.error;
    });
  }

  public async waitForDeposit(txHash: string, timeout?: number): Promise<Result<DepositRecord>> {
    const hash = canonicalTxHash(txHash);
    // The relay retries an under-confirmed notify for a while; re-notifying covers a confirmation that takes longer.
    return waitWhileNotifying(
      { apiUrl: this.relayApiUrl, chainId: this.chainId, txHash: hash },
      RENOTIFY_INTERVAL_MS,
      () =>
        waitForDeposit(this.relayApiUrl, toDepositId(this.chainId, hash, DEPOSIT_OUTPUT_INDEX), {
          timeout: Math.max(resolveTimeoutMs(timeout, 0), BITCOIN_SETTLEMENT_FLOOR_MS),
          pollIntervalMs: this.chainConfig.pollingConfig.pollingIntervalMs,
        }),
    );
  }

  public async getDepositRecord(txHash: string): Promise<Result<DepositRecord>> {
    return getDeposit(this.relayApiUrl, toDepositId(this.chainId, canonicalTxHash(txHash), DEPOSIT_OUTPUT_INDEX));
  }

  /**
   * In sats; MPC Bitcoin is BTC only, so `token` does not choose anything. Sums the confirmed UTXOs a single deposit could
   * select, so `0n` for an address that can only receive (`3…`, P2WSH). The deposit's miner fee comes out of this too: use
   * {@link getMaxDepositAmount} for a "max" amount.
   */
  public async getDeposit(params: GetDepositParams<BitcoinMpcChainKey>): Promise<bigint> {
    if (isReceiveOnlyBitcoinMpcAddress(params.srcAddress)) return 0n;
    const { kind } = parseBitcoinMpcAddress(params.srcAddress);
    const esplora = this.esplora;
    const confirmed = (await esplora.getUtxos(params.srcAddress)).filter(u => u.confirmed);
    const spendableAt = (feeRate: number) => spendableBitcoinMpcBalance(confirmed, kind, feeRate);
    // A higher rate only drops small coins, so when the lowest and highest rates agree the live one cannot matter.
    const balance = spendableAt(1);
    if (balance === spendableAt(MAX_FEE_RATE_SAT_VB)) return balance;
    return spendableAt(await esplora.getFeeRate());
  }

  /**
   * The amount for a "Max" button, in sats: the most one deposit can send after its miner fee, or `0n` when the address
   * cannot fund one. Priced 20% over the live fee rate, so it still fits if the rate rises a little before signing.
   */
  public async getMaxDepositAmount(srcAddress: string): Promise<bigint> {
    if (isReceiveOnlyBitcoinMpcAddress(srcAddress)) return 0n;
    const { kind } = parseBitcoinMpcAddress(srcAddress);
    const [utxos, feeRate] = await Promise.all([this.esplora.getUtxos(srcAddress), this.esplora.getFeeRate()]);
    const confirmed = utxos.filter(u => u.confirmed);
    return maxBitcoinMpcDepositAmount(confirmed, kind, Math.min(Math.ceil(feeRate * 1.2), MAX_FEE_RATE_SAT_VB));
  }

  public async getWalletBalance(params: GetBalanceParams<BitcoinMpcChainKey>): Promise<bigint> {
    return this.getDeposit({
      srcChainKey: params.srcChainKey,
      srcAddress: params.srcAddress,
      token: params.token.address,
    });
  }

  /** Keyed by `token.address`. */
  public async getWalletBalances(params: GetBalancesParams<BitcoinMpcChainKey>): Promise<WalletBalanceMap> {
    const { srcChainKey, srcAddress, tokens } = params;
    const collector = createBalanceCollector({ logger: this.config.logger, chainKey: srcChainKey });
    await settleWalletBalances(collector, tokens, token => this.getWalletBalance({ srcChainKey, srcAddress, token }));
    return collector.finish();
  }

  /** Fee (sats) of a one-input deposit with change from the sender's address type, at the current 3-block rate. */
  public async estimateGas(params: EstimateGasParams<BitcoinMpcChainKey>): Promise<BitcoinMpcGasEstimate> {
    const kind = parseBitcoinMpcAddress(params.tx.from).kind;
    const feeRate = await this.esplora.getFeeRate();
    return { fee: bitcoinMpcDepositFee(kind, 1, true, feeRate), feeRate };
  }

  /** Withdraw / borrow (hub→Bitcoin) via the MPC relay; resolves to the `trackingId`. Raw mode is unsupported. */
  public async sendMessage<Raw extends boolean>(
    params: SendMessageParams<BitcoinMpcChainKey, Raw>,
  ): Promise<TxReturnType<BitcoinMpcChainKey, Raw>> {
    if ('raw' in params && params.raw) {
      throw new Error('[BitcoinMpcSpokeService.sendMessage] raw mode is not supported for MPC Bitcoin withdrawals');
    }
    // `data` is variable-length inside the signed digest's unframed concat, so `to` must be exactly 20 bytes.
    if (!isAddress(params.dstAddress)) {
      throw new Error(`[BitcoinMpcSpokeService.sendMessage] invalid hub wallet address: ${params.dstAddress}`);
    }

    const sender = bitcoinMpcIdentityBytes(params.srcAddress);
    const message = {
      to: params.dstAddress as Hex, // hub wallet that executes the calls
      data: params.payload,
      nonce: randomWithdrawNonce(),
      chainId: BigInt(this.chainId), // the relay's source-chain id, not the hub's
      sender,
    };
    const text = bitcoinMpcSignText(computeSignedMessageHash(message));
    const signature = normalizeBitcoinMpcSignature(await params.walletProvider.signBip322Message(text));
    // Fails here, with a specific reason, rather than at the relay if the wallet signed for another key or text.
    verifyBitcoinMpcSignature(text, sender, signature);

    const request = {
      message: { ...message, nonce: message.nonce.toString(), chainId: message.chainId.toString() },
      signature: signature.signature,
      scheme: signature.scheme,
    };
    const trackingId = await submitFreshWithdrawWithBackoff(async () => {
      const res = await submitWithdraw(this.relayApiUrl, request);
      if (!res.ok) throw res.error;
      return res.value.trackingId;
    });
    return trackingId satisfies string as TxReturnType<BitcoinMpcChainKey, Raw>;
  }

  public async getWithdrawalRecord(trackingId: string): Promise<Result<WithdrawalRecord>> {
    return getWithdrawal(this.relayApiUrl, trackingId);
  }

  public async waitForWithdrawal(
    trackingId: string,
    timeout?: number,
    until?: WithdrawalSettledOn,
  ): Promise<Result<WithdrawalRecord>> {
    return waitForWithdrawal(this.relayApiUrl, trackingId, {
      until,
      timeout: Math.max(resolveTimeoutMs(timeout, 0), BITCOIN_SETTLEMENT_FLOOR_MS),
      pollIntervalMs: this.chainConfig.pollingConfig.pollingIntervalMs,
    });
  }

  /** Notify the relay of a hub tx releasing to Bitcoin; it has no hub watcher and learns of it only through `/notify`. */
  public async submitHubRelease(release: HubRelease): Promise<Result<void>> {
    const { hubChainId, hubTxHash } = release;
    try {
      await this.retryNotify(() => notify(this.relayApiUrl, hubChainId, hubTxHash, 'withdrawal'));
      return { ok: true, value: undefined };
    } catch (error) {
      // The hub has already burned the tokens; the hash is what a retry has to re-notify.
      return {
        ok: false,
        error: new Error(`mpc-relay: hub tx ${hubTxHash} was not notified — re-notify it to release`, { cause: error }),
      };
    }
  }

  /** Wait until a notified release is paid, re-notifying: the verifier waits on hub confirmations and may drop an early notify. */
  public async waitForHubRelease(release: HubRelease, timeout?: number): Promise<Result<DepositRecord>> {
    const { hubChainId, hubTxHash } = release;
    return waitWhileNotifying(
      { apiUrl: this.relayApiUrl, chainId: hubChainId, txHash: hubTxHash, type: 'withdrawal' },
      RENOTIFY_INTERVAL_MS,
      () =>
        waitForHubRelease(this.relayApiUrl, release, {
          timeout: Math.max(resolveTimeoutMs(timeout, 0), BITCOIN_SETTLEMENT_FLOOR_MS),
          pollIntervalMs: this.chainConfig.pollingConfig.pollingIntervalMs,
        }),
    );
  }

  public async getHubReleaseRecord(release: HubRelease): Promise<Result<DepositRecord>> {
    return getDeposit(this.relayApiUrl, toHubReleaseId(release));
  }

  public async waitForTransactionReceipt(
    params: WaitForTxReceiptParams<BitcoinMpcChainKey>,
  ): Promise<Result<WaitForTxReceiptReturnType<BitcoinMpcChainKey>>> {
    const txid = canonicalTxHash(params.txHash);
    const polling = this.chainConfig.pollingConfig;
    const receipt = await pollUntil(
      async (remainingMs): Promise<BitcoinMpcRawTransactionReceipt | undefined> => {
        if (remainingMs <= 0) return undefined;
        try {
          const status = await this.esplora.getTxStatus(txid);
          if (status?.confirmed) return { txid, confirmed: true, block_height: status.blockHeight };
        } catch (error) {
          this.config.logger.debug('[BitcoinMpcSpokeService.waitForTransactionReceipt] poll error', { error });
        }
        return undefined;
      },
      {
        intervalMs: resolveTimeoutMs(params.pollingIntervalMs, polling.pollingIntervalMs),
        timeoutMs: resolveTimeoutMs(params.maxTimeoutMs, polling.maxTimeoutMs),
      },
    );
    if (receipt) return { ok: true, value: { status: 'success', receipt } };
    return { ok: true, value: { status: 'timeout', error: new Error(`bitcoin tx ${txid} not confirmed in time`) } };
  }
}
