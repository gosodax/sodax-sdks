// Reads of the XRP Ledger over rippled's JSON-RPC, as far as a release or a trustline needs them.
export const XRP_RPC_TIMEOUT_MS = 15_000;

// RippleState flags: the low or high account has an owner reserve locked for this line.
const LSF_LOW_RESERVE = 0x00010000;
const LSF_HIGH_RESERVE = 0x00020000;

export type XrpTrustLine = {
  currency: string;
  account: string;
  balance: string;
  limit: string;
  peer_authorized?: boolean;
};

/** The timeout signal covers the body read too: a node can send headers and then stall the stream. */
export async function xrplRpc<T>(
  rpcUrl: string,
  method: string,
  params: Record<string, unknown>,
  timeoutMs = XRP_RPC_TIMEOUT_MS,
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(rpcUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ method, params: [params] }),
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`xrpl rpc ${method}: ${res.status}`);
    const body = (await res.json()) as { result?: T & { error?: string; error_message?: string } };
    if (!body.result) throw new Error(`xrpl rpc ${method}: no result`);
    if (body.result.error) {
      throw new Error(`xrpl rpc ${method}: ${body.result.error} ${body.result.error_message ?? ''}`.trim());
    }
    return body.result as T;
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Error(`xrpl rpc ${method}: timed out after ${timeoutMs}ms`, { cause: error });
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

/** `fallback` when rippled reports the account or ledger entry does not exist; any other error still throws. */
export async function orIfMissing<T>(read: Promise<T>, fallback: T): Promise<T> {
  try {
    return await read;
  } catch (error) {
    if (error instanceof Error && /actNotFound|entryNotFound/.test(error.message)) return fallback;
    throw error;
  }
}

/** `undefined` for an address nobody has funded yet. */
export async function readXrpAccountRoot(
  rpcUrl: string,
  account: string,
): Promise<{ flags: number; transferRate?: number } | undefined> {
  const info = await orIfMissing(
    xrplRpc<{ account_data?: { Flags?: number; TransferRate?: number } }>(rpcUrl, 'account_info', {
      account,
      ledger_index: 'validated',
    }),
    undefined,
  );
  return info && { flags: info.account_data?.Flags ?? 0, transferRate: info.account_data?.TransferRate };
}

/** The least a Payment can carry to create an account. */
export async function readXrpBaseReserveDrops(rpcUrl: string): Promise<bigint> {
  const res = await xrplRpc<{ state?: { validated_ledger?: { reserve_base?: number } } }>(rpcUrl, 'server_state', {});
  const reserve = res.state?.validated_ledger?.reserve_base;
  if (typeof reserve !== 'number') throw new Error('[XrpSpokeService] server_state returned no reserve_base');
  return BigInt(reserve);
}

export async function readXrpTrustline(rpcUrl: string, holder: string, issuer: string, currency: string) {
  const [lines, state, issuerRoot] = await Promise.all([
    orIfMissing(
      xrplRpc<{ lines?: XrpTrustLine[] }>(rpcUrl, 'account_lines', {
        account: holder,
        peer: issuer,
        ledger_index: 'validated',
      }),
      { lines: [] },
    ),
    // account_lines reports only the ordinary freeze, which still lets the holder receive; a deep freeze does not.
    orIfMissing(
      xrplRpc<{ node?: { Flags?: number; LowLimit?: { issuer?: string } } }>(rpcUrl, 'ledger_entry', {
        ripple_state: { accounts: [holder, issuer], currency },
        ledger_index: 'validated',
      }),
      {},
    ),
    readXrpAccountRoot(rpcUrl, issuer),
  ]);
  const stateFlags = state.node?.Flags ?? 0;
  // RippleState names its low account in LowLimit.issuer; each side has its own reserve flag.
  const holderIsLow = state.node?.LowLimit?.issuer === holder;
  return {
    // The two reads can land on different ledgers; a line whose RippleState is gone no longer exists.
    line: state.node && lines.lines?.find(l => l.currency === currency && l.account === issuer),
    stateFlags,
    holderReserved: (stateFlags & (holderIsLow ? LSF_LOW_RESERVE : LSF_HIGH_RESERVE)) !== 0,
    issuer: issuerRoot ?? { flags: 0 },
  };
}

export function parseXrplDecimal(value: string): { mantissa: bigint; exponent: number } {
  const match = /^(-?)(\d*)(?:\.(\d*))?(?:e([+-]?\d{1,3}))?$/i.exec(value);
  const [, sign = '', whole = '', frac = '', exponent = '0'] = match ?? [];
  if (!match || (whole === '' && frac === '')) throw new Error(`[XrpSpokeService] unreadable XRPL amount: ${value}`);
  const digits = BigInt(`${whole}${frac}` || '0');
  return { mantissa: sign === '-' ? -digits : digits, exponent: Number(exponent) - frac.length };
}

/** Subtracted exactly and then floored, so dust in either value never adds room. */
export function xrpTrustlineRoom(limit: string, balance: string, decimals: number): bigint {
  const parsedLimit = parseXrplDecimal(limit);
  const parsedBalance = parseXrplDecimal(balance);
  const exponent = Math.min(parsedLimit.exponent, parsedBalance.exponent);
  const room =
    parsedLimit.mantissa * 10n ** BigInt(parsedLimit.exponent - exponent) -
    parsedBalance.mantissa * 10n ** BigInt(parsedBalance.exponent - exponent);
  const shift = exponent + decimals;
  if (shift >= 0) return room * 10n ** BigInt(shift);
  const divisor = 10n ** BigInt(-shift);
  return room / divisor - (room < 0n && room % divisor !== 0n ? 1n : 0n);
}
