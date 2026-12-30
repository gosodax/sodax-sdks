// Every Esplora field is validated before use: these numbers feed a fee and a payment, so a misbehaving endpoint must
// fail the read rather than shape the transaction.
import { trimTrailingSlashes } from '../../../backendApi/api-utils.js';

const ESPLORA_TIMEOUT_MS = 15_000;
/** Refuses an estimate above this (sat/vB): a broken endpoint must not drain the wallet into fees. */
export const MAX_FEE_RATE_SAT_VB = 500;
/** Confirmation target (blocks) for the fee estimate. */
const FEE_TARGET_BLOCKS = '3';

export type EsploraUtxo = { txid: string; vout: number; value: bigint; confirmed: boolean };
export type EsploraTxStatus = { confirmed: boolean; blockHeight?: number };

/** The node refused this transaction outright and does not hold it, so there is no payment to settle. */
export class BitcoinBroadcastRejectedError extends Error {
  constructor(reason: string) {
    super(`esplora /tx: broadcast rejected by the node: ${reason}`);
    this.name = 'BitcoinBroadcastRejectedError';
  }
}

/**
 * Bitcoin Core's -22 (undecodable) and -26 (failed policy or script checks), in both formats Esplora servers print. Core
 * gives neither for a transaction it holds. -25 (inputs missing or spent) is left out: Core also answers it for a
 * transaction that already confirmed and had its outputs spent, where a second deposit would pay twice.
 */
const DEFINITE_REJECTION = /^sendrawtransaction RPC error(?: |: \{"code":)-2[26]\b/;

function fail(where: string, what: string): never {
  throw new Error(`esplora ${where}: ${what}`);
}

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
const asTxid = (v: unknown, where: string): string =>
  typeof v === 'string' && /^[0-9a-f]{64}$/.test(v) ? v : fail(where, 'txid is not 64 lowercase hex characters');
const asCount = (v: unknown, where: string, what: string): number =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : fail(where, `${what} is not a non-negative integer`);

export function createEsploraClient(baseUrl: string) {
  const base = trimTrailingSlashes(baseUrl);

  const request = (path: string, init?: RequestInit): Promise<Response> =>
    fetch(`${base}${path}`, { ...init, signal: AbortSignal.timeout(ESPLORA_TIMEOUT_MS) });

  async function getJson(path: string): Promise<unknown> {
    const res = await request(path);
    if (!res.ok) fail(path, `HTTP ${res.status}`);
    return res.json();
  }

  return {
    async getUtxos(address: string): Promise<EsploraUtxo[]> {
      const where = `/address/${address}/utxo`;
      const rows = await getJson(where);
      if (!Array.isArray(rows)) fail(where, 'response is not an array');
      return rows.map(row => {
        if (!isRecord(row) || !isRecord(row.status)) fail(where, 'utxo is not an object');
        return {
          txid: asTxid(row.txid, where),
          vout: asCount(row.vout, where, 'vout'),
          value: BigInt(asCount(row.value, where, 'value')),
          confirmed: row.status.confirmed === true,
        };
      });
    },

    /** Full serialized transaction: a legacy (P2PKH) input must carry its previous transaction. */
    async getTxHex(txid: string): Promise<string> {
      const where = `/tx/${txid}/hex`;
      const res = await request(where);
      if (!res.ok) fail(where, `HTTP ${res.status}`);
      const text = (await res.text()).trim();
      return /^([0-9a-f]{2})+$/.test(text) ? text : fail(where, 'not hex');
    },

    /** sat/vB for a 3-block target, rounded up, at least 1. */
    async getFeeRate(): Promise<number> {
      const where = '/fee-estimates';
      const body = await getJson(where);
      if (!isRecord(body)) fail(where, 'response is not an object');
      const rate = body[FEE_TARGET_BLOCKS];
      if (typeof rate !== 'number' || !Number.isFinite(rate) || rate <= 0) fail(where, 'no 3-block estimate');
      const rounded = Math.max(1, Math.ceil(rate));
      if (rounded > MAX_FEE_RATE_SAT_VB) fail(where, `fee rate ${rounded} sat/vB is over ${MAX_FEE_RATE_SAT_VB}`);
      return rounded;
    },

    /** Whether the node holds the transaction. `/status` cannot tell: it answers `confirmed: false` for an unknown one. */
    async hasTx(txid: string): Promise<boolean> {
      const where = `/tx/${txid}`;
      const res = await request(where);
      if (res.status === 404) return false;
      if (!res.ok) fail(where, `HTTP ${res.status}`);
      const body: unknown = await res.json();
      return (isRecord(body) && body.txid === txid) || fail(where, 'the answer is not this transaction');
    },

    /** The confirmed transaction that spent this coin, or `undefined` while there is none. */
    async getConfirmedSpender(txid: string, vout: number): Promise<string | undefined> {
      const where = `/tx/${txid}/outspend/${vout}`;
      const body = await getJson(where);
      if (!isRecord(body) || typeof body.spent !== 'boolean') fail(where, 'the answer does not say if it is spent');
      const isConfirmed = body.spent && isRecord(body.status) && body.status.confirmed === true;
      return isConfirmed ? asTxid(body.txid, where) : undefined;
    },

    async getTxStatus(txid: string): Promise<EsploraTxStatus | null> {
      const where = `/tx/${txid}/status`;
      const res = await request(where);
      if (res.status === 404) return null;
      if (!res.ok) fail(where, `HTTP ${res.status}`);
      const body: unknown = await res.json();
      if (!isRecord(body)) fail(where, 'response is not an object');
      const confirmed = body.confirmed === true;
      return confirmed ? { confirmed, blockHeight: asCount(body.block_height, where, 'block_height') } : { confirmed };
    },

    /**
     * Resolves to the txid the node reports. A definite rejection throws
     * {@link BitcoinBroadcastRejectedError}; any other non-ok response (timeout, 5xx, `already known`, unparseable) throws
     * a plain error the caller must treat as uncertain, because the transaction may still have been accepted.
     */
    async broadcast(rawHex: string): Promise<string> {
      const res = await request('/tx', { method: 'POST', body: rawHex });
      const text = (await res.text()).trim();
      if (!res.ok) {
        const reason = `HTTP ${res.status}: ${text.slice(0, 200)}`;
        if (DEFINITE_REJECTION.test(text)) throw new BitcoinBroadcastRejectedError(reason);
        fail('/tx', `broadcast failed (${reason})`);
      }
      return asTxid(text, '/tx');
    },
  };
}
