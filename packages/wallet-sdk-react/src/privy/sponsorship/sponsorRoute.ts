import { isRecord } from '@/shared/guards.js';

export type RouteDecision =
  /** `chainId`: the chain read, which a forwarded send is pinned to. */
  | { readonly kind: 'forward'; readonly chainId?: number }
  | { readonly kind: 'sponsor' }
  | { readonly kind: 'empty-capabilities' }
  | { readonly kind: 'reject'; readonly message: string };

const FORWARD = { kind: 'forward' } as const satisfies RouteDecision;
const SPONSOR: RouteDecision = { kind: 'sponsor' };
const EMPTY_CAPABILITIES = { kind: 'empty-capabilities' } as const satisfies RouteDecision;
const reject = (message: string): RouteDecision => ({ kind: 'reject', message });

/** `params[0].chainId` as a number, or undefined when params are not `[{ chainId }]`. */
function requestedChainId(params: unknown): number | undefined {
  if (!Array.isArray(params) || !isRecord(params[0])) return undefined;
  const chainId = params[0].chainId;
  return chainId === undefined || chainId === null ? undefined : Number(chainId);
}

/** A decision now, or a function that decides once the wallet's current chain is known. */
export function decideRoute(
  args: { readonly method: string; readonly params?: unknown },
  sponsoredChainIds: ReadonlySet<number>,
): Exclude<RouteDecision, { readonly kind: 'sponsor' }> | ((walletChainId: number) => RouteDecision) {
  const { method, params } = args;
  switch (method) {
    case 'eth_sendTransaction':
    case 'wallet_sendTransaction':
    case 'wallet_sendCalls': {
      const batch = method === 'wallet_sendCalls';
      return walletChainId => {
        // Read after the wallet's chain, like the rest of the params.
        const requested = requestedChainId(args.params);
        if (requested !== undefined && requested !== walletChainId) {
          const what = batch ? 'batch' : 'transaction';
          return reject(`The ${what} is for chain ${requested}, but the wallet is on chain ${walletChainId}.`);
        }
        if (!sponsoredChainIds.has(walletChainId)) return { kind: 'forward', chainId: walletChainId };
        return batch
          ? reject('Batched sends are not sponsored on this chain. Send each transaction on its own.')
          : SPONSOR;
      };
    }
    case 'wallet_getCapabilities': {
      const chainIds = Array.isArray(params) ? params[1] : undefined;
      if (Array.isArray(chainIds)) {
        return chainIds.some(id => sponsoredChainIds.has(Number(id))) ? EMPTY_CAPABILITIES : FORWARD;
      }
      return walletChainId => (sponsoredChainIds.has(walletChainId) ? EMPTY_CAPABILITIES : FORWARD);
    }
    default:
      return FORWARD;
  }
}
