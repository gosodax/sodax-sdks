import { XService } from '@/core/XService.js';
import type { XToken } from '@sodax/types';

const DEFAULT_RPC = 'https://xrplcluster.com';
const NATIVE_XRP = '0x0000000000000000000000000000000000000000';

/**
 * 3-character symbols stay ASCII; longer ones become the 160-bit code (zero-padded to 20 bytes), as rippled reports
 * them. Mirrors `xrpCurrencyCode` in the sdk, which this package cannot depend on.
 */
function currencyCode(symbol: string): string {
  if (symbol.length <= 3) return symbol;
  return Array.from(new TextEncoder().encode(symbol), byte => byte.toString(16).padStart(2, '0'))
    .join('')
    .padEnd(40, '0')
    .toUpperCase();
}

/**
 * The XRPL (currency, issuer) of a token, whose address is either `<issuer>` or, for issuers of several tokens,
 * `<40-hex currency>:<issuer>`. Mirrors `xrpTokenRef` in the sdk.
 */
export function xrpTokenRef(token: { address: string; symbol: string }): { currency: string; issuer: string } {
  const sep = token.address.indexOf(':');
  if (sep === -1) return { currency: currencyCode(token.symbol), issuer: token.address };
  return { currency: token.address.slice(0, sep).toUpperCase(), issuer: token.address.slice(sep + 1) };
}

export class XrpXService extends XService {
  private static instance: XrpXService;

  public rpcUrl: string;

  private constructor(config?: { rpcUrl?: string }) {
    super('XRP');
    this.rpcUrl = config?.rpcUrl ?? DEFAULT_RPC;
  }

  public static getInstance(config?: { rpcUrl?: string }): XrpXService {
    if (!XrpXService.instance) {
      XrpXService.instance = new XrpXService(config);
    } else if (config?.rpcUrl) {
      XrpXService.instance.rpcUrl = config.rpcUrl;
    }
    return XrpXService.instance;
  }

  private async rpc<T>(method: string, params: Record<string, unknown>): Promise<T | undefined> {
    const res = await fetch(this.rpcUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ method, params: [params] }),
    });
    const body = (await res.json()) as { result?: T };
    return body.result;
  }

  /** @warning Failures return `0n`, indistinguishable from a zero balance. */
  override async getBalance(address: string | undefined, xToken: XToken): Promise<bigint> {
    if (!address) return 0n;
    try {
      // Native XRP: `account_info` reports drops.
      if (xToken.symbol === 'XRP' || xToken.address.toLowerCase() === NATIVE_XRP) {
        const info = await this.rpc<{ account_data?: { Balance?: string } }>('account_info', {
          account: address,
          ledger_index: 'validated',
        });
        return BigInt(info?.account_data?.Balance ?? 0);
      }
      // IOU: the balance lives on the trustline to the token's issuer, in the token's currency.
      const { currency: wanted, issuer } = xrpTokenRef(xToken);
      let marker: unknown;
      do {
        const page = await this.rpc<{
          lines?: { currency: string; account: string; balance: string }[];
          marker?: unknown;
        }>('account_lines', {
          account: address,
          peer: issuer,
          ledger_index: 'validated',
          ...(marker === undefined ? {} : { marker }),
        });
        const line = page?.lines?.find(l => l.currency === wanted && l.account === issuer);
        if (line) return toBaseUnits(line.balance, xToken.decimals);
        marker = page?.marker;
      } while (marker !== undefined);
      return 0n;
    } catch (error) {
      console.error('Error fetching XRPL balance:', error);
      return 0n;
    }
  }
}

// Mirrors `toBaseUnits` in the sdk, which this package cannot depend on.
function toBaseUnits(value: string, decimals: number): bigint {
  const match = /^(-?)(\d*)(?:\.(\d*))?(?:e([+-]?\d{1,3}))?$/i.exec(value);
  const [, sign = '', whole = '', frac = '', exponent = '0'] = match ?? [];
  if (!match || (whole === '' && frac === '')) throw new Error(`Unreadable XRPL amount: ${value}`);
  const digits = BigInt(`${whole}${frac}` || '0');
  const shift = Number(exponent) - frac.length + decimals;
  const units = shift >= 0 ? digits * 10n ** BigInt(shift) : digits / 10n ** BigInt(-shift);
  return sign === '-' ? -units : units;
}
