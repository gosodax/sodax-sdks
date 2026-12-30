// A Bitcoin payment that SODAX finishes once it is sent: a swap or a bridge through an API. It is signed, saved, sent and
// submitted in that order, so a closed page or an unclear answer leaves a payment to resume, never one to pay again.
import { IndeterminateOutcomeError, type IBitcoinWalletProvider } from '@sodax/types';
import { BitcoinBroadcastRejectedError } from './bitcoin-mpc-esplora.js';
import { readSignedBitcoinTx } from './bitcoin-mpc-tx.js';
import { isTooLateToSendBitcoin } from './bitcoin-mpc-utils.js';

type MaybePromise<T> = T | Promise<T>;

/** `T` as JSON keeps it, with bigints as decimal strings. */
export type JsonSafe<T> = T extends bigint ? string : T extends object ? { [K in keyof T]: JsonSafe<T[K]> } : T;

/** A signed Bitcoin payment and what SODAX needs to finish it. Safe for JSON. */
export type SavedBitcoinPayment<Order = unknown> = {
  txHash: string;
  rawTx: string;
  /** What `submit` needs besides the `txHash`, such as the rest of the `submitTx` request. */
  order: Order;
  /** The swap's deadline, in unix seconds. */
  deadline?: number;
  /** Set right before the first broadcast: from then on Bitcoin may have the payment. */
  attempted?: boolean;
  /** Bitcoin has the payment. */
  sent?: boolean;
};

/** Your own storage for one payment, such as `localStorage` or a database row. */
export type BitcoinPaymentStore<Order = unknown> = {
  load: () => MaybePromise<SavedBitcoinPayment<Order> | undefined>;
  save: (payment: SavedBitcoinPayment<Order>) => MaybePromise<void>;
  /** Forget the payment, but only when `txHash` is still the saved one. */
  clear: (txHash: string) => MaybePromise<void>;
};

/** The payment inside `tx` of a createIntent answer, and what it must do. */
export type BitcoinPaymentRequest = {
  psbt: string;
  srcAddress: string;
  /** Sats. */
  amount: bigint;
};

export type SignBitcoinPaymentParams<Order> = BitcoinPaymentRequest & {
  walletProvider: Pick<IBitcoinWalletProvider, 'signTransaction'>;
  /** Saved with the payment, bigints as decimal strings. */
  order: Order;
  /** The swap's deadline, in unix seconds. Leave out for a bridge, which has none. */
  deadline?: bigint | string;
  store: { load: () => unknown; save: (payment: SavedBitcoinPayment<JsonSafe<Order>>) => MaybePromise<void> };
};

export type ResumeBitcoinPaymentParams<Order> = {
  store: BitcoinPaymentStore<Order>;
  /** Hands the sent payment to SODAX, through `submitTx`. May run again for the same payment. */
  submit: (order: Order, txHash: string) => Promise<unknown>;
};

export type BitcoinPaymentNetwork = {
  isKnown: (txHash: string) => Promise<boolean>;
  /** Whether another confirmed transaction spent one of its coins, so this one can never confirm. */
  isReplaced: (payment: { txHash: string; rawTx: string }) => Promise<boolean>;
  broadcast: (payment: { txHash: string; rawTx: string }) => Promise<void>;
  notify: (txHash: string) => Promise<void>;
};

const alreadySaved = () => new Error('Finish the saved Bitcoin payment first');

const toJsonSafe = <T>(value: T): JsonSafe<T> =>
  JSON.parse(JSON.stringify(value, (_key, v) => (typeof v === 'bigint' ? v.toString() : v)));

export async function signAndSavePayment<Order>(
  params: SignBitcoinPaymentParams<Order>,
): Promise<SavedBitcoinPayment<JsonSafe<Order>>> {
  const { psbt, walletProvider, deadline, store } = params;
  if (await store.load()) throw alreadySaved();
  const order = toJsonSafe(params.order);
  const signed = readSignedBitcoinTx(await walletProvider.signTransaction(psbt, true), psbt);
  const payment = { ...signed, order, ...(deadline === undefined ? {} : { deadline: Number(deadline) }) };
  // Another tab may have saved one meanwhile. No `await` for a synchronous store, so nothing runs before the save.
  const other = store.load();
  if (other instanceof Promise ? await other : other) throw alreadySaved();
  await store.save(payment);
  return payment;
}

/**
 * Sends the saved payment unless Bitcoin already has it, also when Bitcoin dropped it. A payment that was never offered
 * to Bitcoin is forgotten once it is too late to send, or refused for good. Any other may still confirm, so it stays
 * saved until another transaction has spent its coins.
 */
export async function sendSavedPayment<Order>(
  store: BitcoinPaymentStore<Order>,
  network: BitcoinPaymentNetwork,
): Promise<SavedBitcoinPayment<Order>> {
  const saved = await store.load();
  if (!saved) throw new Error('There is no saved Bitcoin payment');
  const { txHash, deadline, attempted, sent } = saved;

  const isStillSaved = async () => (await store.load())?.txHash === txHash;
  const isKnown = await network.isKnown(txHash).catch(error => {
    // Bitcoin took it before, so a node that cannot be read must not keep it from SODAX.
    if (sent) return true;
    throw error;
  });
  if (isKnown && sent) return saved;
  if (isKnown) {
    await network.notify(txHash);
  } else {
    // A failed lookup settles nothing, and sending the same payment again cannot pay twice.
    if (attempted && (await network.isReplaced(saved).catch(() => false))) {
      await store.clear(txHash);
      throw new Error(`Another transaction spent the coins of ${txHash}, so it was never paid. Start again.`);
    }
    if (deadline !== undefined && isTooLateToSendBitcoin(deadline)) {
      if (attempted) {
        throw new IndeterminateOutcomeError(
          `Bitcoin does not show ${txHash}, and it is too late to send it again. Look it up in a block explorer before you pay again.`,
          { cause: undefined, txHash },
        );
      }
      await store.clear(txHash);
      throw new Error(`Too late to send ${txHash}. Nothing was paid, so start again.`);
    }
    if (!(await isStillSaved())) throw new Error(`${txHash} is no longer the saved Bitcoin payment`);
    await store.save({ ...saved, attempted: true });
    try {
      await network.broadcast(saved);
    } catch (error) {
      const refused = error instanceof Error && error.cause instanceof BitcoinBroadcastRejectedError;
      if (refused && !attempted) await store.clear(txHash);
      throw error;
    }
  }
  const taken = { ...saved, attempted: true, sent: true };
  try {
    if (await isStillSaved()) await store.save(taken);
  } catch {
    // The BTC is on its way and `attempted` is saved, so a failing store must not keep the payment from SODAX.
  }
  return taken;
}
