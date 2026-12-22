import { IndeterminateOutcomeError } from '@sodax/types';
import { type Address, type Hash, numberToHex, ProviderDisconnectedError } from 'viem';
import { isRecord } from '@/shared/guards.js';
import { PrivySponsoredTransactionError } from './errors.js';
import { readSponsoredTransaction, type SponsoredTransaction, safeCause } from './sponsorship/sponsoredSend.js';
import { decideRoute, type RouteDecision } from './sponsorship/sponsorRoute.js';

type RequestArguments = { readonly method: string; readonly params?: unknown };

export type Eip1193Like = { request(args: RequestArguments): Promise<unknown> };

/** The provider wagmi holds for the Privy connector: one stable object, whatever is attached behind it. */
export type DeferredProvider = Eip1193Like & {
  on(event: string, listener: (...args: unknown[]) => void): void;
  removeListener(event: string, listener: (...args: unknown[]) => void): void;
};

type DeferredProviderHandle = {
  readonly provider: DeferredProvider;
};

/** The part of the connector's session the provider reads. */
export type SessionView = {
  readonly address: Address;
  readonly provider: Eip1193Like;
  /** Chains with a sponsored send in flight. Created at connect and kept across a wallet replacement. */
  readonly pendingChains: Set<number>;
};

export type Sponsorship = {
  readonly chainIds: ReadonlySet<number>;
  /** A SponsoredSender in production; any object with this method in tests. */
  readonly sender: { send(tx: SponsoredTransaction, guard?: () => void): Promise<Hash> };
};

export type DeferredProviderDeps = {
  readonly switchChain: (chainId: number) => Promise<unknown>;
  readonly current: () => SessionView | undefined;
  /** The connector's bounded eth_chainId read. */
  readonly readChainId: (provider: Eip1193Like) => Promise<number>;
  /** Absent when no chain is sponsored; its set is never empty. */
  readonly sponsorship?: Sponsorship;
};

const disconnected = () => new ProviderDisconnectedError(new Error('The Privy wallet is not connected.'));

// EIP-1193 errors carry a numeric code. Without one viem wraps the error as UnknownRpcError (-1) and retries the
// request, which would send again; -32003 maps to TransactionRejectedRpcError, which viem never retries.
const SPONSORED_RPC_ERROR_CODE = -32003;

/** The same error, with `SPONSORED_RPC_ERROR_CODE` when it has no numeric code. */
function withRpcCode(error: unknown): unknown {
  if (isRecord(error) && typeof error.code !== 'number') error.code = SPONSORED_RPC_ERROR_CODE;
  return error;
}

/**
 * `wallet_switchEthereumChain` is routed to `switchChain` so a caller going through the wallet client
 * gets the connector's validated switch — Privy's own handler accepts any chain id. Detached requests
 * fail with 4900 and are never queued: a replay after a later login could sign as a different user.
 */
export function createDeferredProvider(deps: DeferredProviderDeps): DeferredProviderHandle {
  const provider: DeferredProvider = {
    async request(args) {
      const s = deps.current();
      if (!s) throw disconnected();
      if (args.method === 'wallet_switchEthereumChain') {
        await deps.switchChain(parseSwitchChainId(args.params));
        return null;
      }
      const { sponsorship } = deps;
      // Never timed: signing may be waiting on Privy's MFA prompt or confirmation modal.
      if (!sponsorship) return s.provider.request(args);

      const route = decideRoute(args, sponsorship.chainIds);
      if (typeof route !== 'function') return act(route, s, args);
      let chainId: number;
      let live: SessionView;
      let decision: RouteDecision;
      try {
        chainId = await readWalletChainId(deps, s);
        // Everything up to the forward or the sender's guard runs synchronously from here.
        live = liveSession(deps, s);
        decision = route(chainId);
        if (decision.kind === 'sponsor') {
          const tx = readSponsoredTransaction(args.params, chainId, s.address);
          // An unknown outcome, not a refusal: a retry of this request must not send once the earlier one ends.
          if (s.pendingChains.has(chainId)) {
            throw new IndeterminateOutcomeError(
              'Another sponsored transaction from this wallet on this chain is still pending, so this one was not sent. Check the wallet on the block explorer before sending again.',
              {
                cause: new PrivySponsoredTransactionError(
                  'Another sponsored transaction is pending; nothing was sent.',
                ),
              },
            );
          }
          s.pendingChains.add(chainId);
          try {
            // Checked again right before Privy is called: a disconnect that keeps Privy logged in sends nothing.
            return await sponsorship.sender.send(tx, () => {
              liveSession(deps, s);
            });
          } finally {
            s.pendingChains.delete(chainId);
          }
        }
      } catch (error) {
        // The one place causes are made safe: every error of the sponsorship path leaves through here.
        throw withRpcCode(safeCause(error));
      }
      // Pinned to the chain read: without a chainId Privy sends on its current chain, which may be sponsored by now.
      if (decision.kind === 'forward' && SEND_METHODS.has(args.method)) {
        return live.provider.request(withChainId(args, chainId));
      }
      return act(decision, live, args);
    },
    // Privy's provider events are not forwarded: the connector reports chain and session changes itself.
    on() {},
    removeListener() {},
  };

  return { provider };
}

const SEND_METHODS: ReadonlySet<string> = new Set([
  'eth_sendTransaction',
  'wallet_sendTransaction',
  'wallet_sendCalls',
]);

/** A new request: `args` with `params[0].chainId` set to the chain read; routing refused any other requested chain. */
function withChainId(args: RequestArguments, chainId: number): RequestArguments {
  if (!Array.isArray(args.params) || !isRecord(args.params[0])) return args;
  const [first, ...rest] = args.params;
  return { ...args, params: [{ ...first, chainId: numberToHex(chainId) }, ...rest] };
}

/** The current session while it is still the connection of `s`; throws 4900 after a disconnect or a new connect. */
function liveSession(deps: DeferredProviderDeps, s: SessionView): SessionView {
  const live = deps.current();
  // Each connect creates its own `pendingChains` and a wallet replacement keeps it, so it identifies the connection.
  if (live?.pendingChains !== s.pendingChains) throw disconnected();
  return live;
}

/** The wallet's chain for a send or capabilities request. Any failure means nothing was sent. */
async function readWalletChainId(deps: DeferredProviderDeps, s: SessionView): Promise<number> {
  let chainId: number;
  try {
    chainId = await deps.readChainId(s.provider);
  } catch (error) {
    // Wrapped, not passed on: a code such as -32602 would make viem fall back to wallet_sendTransaction.
    throw new PrivySponsoredTransactionError('Could not read the wallet chain; nothing was sent.', undefined, error);
  }
  if (!Number.isSafeInteger(chainId) || chainId <= 0) {
    throw new PrivySponsoredTransactionError('The wallet returned an invalid chain id.');
  }
  return chainId;
}

/** Every decision but `sponsor`, which needs the chain id read for it. */
function act(
  decision: Exclude<RouteDecision, { readonly kind: 'sponsor' }>,
  session: SessionView,
  args: RequestArguments,
): unknown {
  switch (decision.kind) {
    case 'forward':
      return session.provider.request(args);
    case 'empty-capabilities':
      return {};
    case 'reject':
      throw withRpcCode(new PrivySponsoredTransactionError(decision.message));
  }
}

function parseSwitchChainId(params: unknown): number {
  const first: unknown = Array.isArray(params) ? params[0] : undefined;
  const chainId = isRecord(first) ? first.chainId : undefined;
  const parsed = typeof chainId === 'string' || typeof chainId === 'number' ? Number(chainId) : Number.NaN;
  if (!Number.isInteger(parsed)) throw new Error('Invalid wallet_switchEthereumChain params.');
  return parsed;
}
