// Every Esplora field is validated before use: these numbers feed a fee and a payment, so a misbehaving endpoint must
// fail the read rather than shape the transaction.

const ESPLORA_TIMEOUT_MS = 15_000;
/** Refuses an estimate above this (sat/vB): a broken endpoint must not drain the wallet into fees. */
export const MAX_FEE_RATE_SAT_VB = 500;
/** Confirmation target (blocks) for the fee estimate. */
const FEE_TARGET_BLOCKS = '3';

export type EsploraUtxo = { txid: string; vout: number; value: bigint; confirmed: boolean };
export type EsploraTxStatus = { confirmed: boolean; blockHeight?: number };

/**
 * The node refused this transaction outright (consensus/policy: spent input, min-relay-fee, dust): it can never confirm,
 * so the caller must treat it as a definite failure, not an uncertain one. `already known`/`in mempool` is NOT this.
 */
export class BitcoinBroadcastRejectedError extends Error {
  constructor(reason: string) {
    super(`esplora /tx: broadcast rejected by the node: ${reason}`);
    this.name = 'BitcoinBroadcastRejectedError';
  }
}

// Bitcoin Core submission codes: -26 (policy/consensus reject) and -25 (missing/spent inputs). `-27`/`already` means the
// transaction already exists, which is not a rejection of a never-to-exist tx, so it stays uncertain, not definite.
const DEFINITE_REJECT_RPC_CODES = new Set([-26, -25]);
const DEFINITE_REJECT_REASONS =
  /min relay fee not met|\bdust\b|bad-txns|insufficient fee|missing or spent|missingorspent|txn-mempool-conflict|non-final|scriptpubkey/i;

/** True only when the body names a definite policy/consensus rejection; `already known`/`in mempool` is excluded. */
function isDefiniteBroadcastRejection(body: string): boolean {
  if (/already (in|known)|txn-already/i.test(body)) return false;
  const code = body.match(/"code"\s*:\s*(-?\d+)/);
  if (code) return DEFINITE_REJECT_RPC_CODES.has(Number(code[1]));
  return DEFINITE_REJECT_REASONS.test(body);
}

function fail(where: string, what: string): never {
  throw new Error(`esplora ${where}: ${what}`);
}

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
const asTxid = (v: unknown, where: string): string =>
  typeof v === 'string' && /^[0-9a-f]{64}$/.test(v) ? v : fail(where, 'txid is not 64 lowercase hex characters');
const asCount = (v: unknown, where: string, what: string): number =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : fail(where, `${what} is not a non-negative integer`);

/** Scans back rather than using a regex that backtracks on a long run of slashes. */
function trimTrailingSlashes(url: string): string {
  let end = url.length;
  while (end > 0 && url[end - 1] === '/') end--;
  return url.slice(0, end);
}

export function createEsploraClient(baseUrl: string) {
  const base = trimTrailingSlashes(baseUrl);

  async function get(path: string): Promise<Response> {
    const res = await fetch(`${base}${path}`, { signal: AbortSignal.timeout(ESPLORA_TIMEOUT_MS) });
    return res;
  }

  async function getJson(path: string): Promise<unknown> {
    const res = await get(path);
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

    /** Confirmed balance in sats (funded minus spent); mempool activity is not counted. */
    async getBalance(address: string): Promise<bigint> {
      const where = `/address/${address}`;
      const body = await getJson(where);
      if (!isRecord(body) || !isRecord(body.chain_stats)) fail(where, 'chain_stats missing');
      const funded = asCount(body.chain_stats.funded_txo_sum, where, 'funded_txo_sum');
      const spent = asCount(body.chain_stats.spent_txo_sum, where, 'spent_txo_sum');
      return BigInt(funded) - BigInt(spent);
    },

    /** Full serialized transaction: a legacy (P2PKH) input must carry its previous transaction. */
    async getTxHex(txid: string): Promise<string> {
      const where = `/tx/${txid}/hex`;
      const res = await get(where);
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

    async getTxStatus(txid: string): Promise<EsploraTxStatus | null> {
      const where = `/tx/${txid}/status`;
      const res = await get(where);
      if (res.status === 404) return null;
      if (!res.ok) fail(where, `HTTP ${res.status}`);
      const body: unknown = await res.json();
      if (!isRecord(body)) fail(where, 'response is not an object');
      const confirmed = body.confirmed === true;
      return confirmed ? { confirmed, blockHeight: asCount(body.block_height, where, 'block_height') } : { confirmed };
    },

    /**
     * Resolves to the txid the node reports. A definite policy/consensus rejection throws
     * {@link BitcoinBroadcastRejectedError}; any other non-ok response (timeout, 5xx, `already known`, unparseable) throws
     * a plain error the caller must treat as uncertain, because the transaction may still have been accepted.
     */
    async broadcast(rawHex: string): Promise<string> {
      const res = await fetch(`${base}/tx`, {
        method: 'POST',
        body: rawHex,
        signal: AbortSignal.timeout(ESPLORA_TIMEOUT_MS),
      });
      const text = (await res.text()).trim();
      if (!res.ok) {
        const reason = `HTTP ${res.status}: ${text.slice(0, 200)}`;
        if (isDefiniteBroadcastRejection(text)) throw new BitcoinBroadcastRejectedError(reason);
        fail('/tx', `broadcast failed (${reason})`);
      }
      return asTxid(text, '/tx');
    },
  };
}
