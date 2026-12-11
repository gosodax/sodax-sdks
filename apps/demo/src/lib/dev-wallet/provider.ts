import { EIP1193ProviderRpcError, InvalidParamsRpcError, numberToHex, SwitchChainError } from 'viem';

type Listener = (...args: unknown[]) => void;

export type DevWalletProvider = {
  request(args: { method: string; params?: unknown }): Promise<unknown>;
  on(event: string, listener: Listener): void;
  removeListener(event: string, listener: Listener): void;
};

export type DevWalletInfo = { address: string; chainIds: number[] };

const CONNECTED_KEY = 'sodax-demo:dev-wallet-connected';

/** Checks the signer's `dev_wallet_info` result. */
export function parseDevWalletInfo(value: unknown): DevWalletInfo {
  if (typeof value === 'object' && value !== null && 'address' in value && 'chainIds' in value) {
    const { address, chainIds } = value;
    if (typeof address === 'string' && Array.isArray(chainIds)) {
      const numbers = chainIds.filter((id): id is number => typeof id === 'number');
      if (numbers.length === chainIds.length) return { address, chainIds: numbers };
    }
  }
  throw new Error('Dev wallet: unexpected dev_wallet_info result');
}

/** Reads the chain id from `wallet_switchEthereumChain` / `wallet_addEthereumChain` params. */
function requestedChainId(params: unknown): number {
  const first: unknown = Array.isArray(params) ? params[0] : undefined;
  if (typeof first === 'object' && first !== null && 'chainId' in first && typeof first.chainId === 'string') {
    return Number(first.chainId);
  }
  throw new EIP1193ProviderRpcError(InvalidParamsRpcError.code, 'Dev wallet: params[0].chainId is missing');
}

/** Posts one JSON-RPC request to the signer and returns its result, throwing its error. */
export async function callSigner(url: string, method: string, params: unknown, chainId?: number): Promise<unknown> {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: Date.now(), method, params, chainId }),
  });
  const body: { result?: unknown; error?: { code: number; message: string } } = await response.json();
  if (body.error) throw new EIP1193ProviderRpcError(body.error.code, body.error.message);
  return body.result;
}

/**
 * EIP-1193 provider for the local dev wallet. Account and chain state live here; every signing and
 * read request is forwarded to the signer process at `url`, which holds the key. Dev builds only.
 */
export function createDevWalletProvider({
  url,
  address,
  chainIds,
}: { url: string } & DevWalletInfo): DevWalletProvider {
  const listeners = new Map<string, Set<Listener>>();
  const emit = (event: string, ...args: unknown[]) => {
    for (const listener of listeners.get(event) ?? []) listener(...args);
  };
  let chainId = chainIds[0];
  let connected = localStorage.getItem(CONNECTED_KEY) === '1';
  const setConnected = (value: boolean) => {
    if (value === connected) return;
    connected = value;
    localStorage.setItem(CONNECTED_KEY, value ? '1' : '0');
    emit('accountsChanged', value ? [address] : []);
    if (value) emit('connect', { chainId: numberToHex(chainId) });
  };
  const requireAllowed = (params: unknown) => {
    const requested = requestedChainId(params);
    if (!chainIds.includes(requested)) {
      throw new EIP1193ProviderRpcError(SwitchChainError.code, `Dev wallet: chain ${requested} is not allowed`);
    }
    return requested;
  };

  return {
    async request({ method, params }) {
      switch (method) {
        case 'eth_chainId':
          return numberToHex(chainId);
        case 'net_version':
          return String(chainId);
        case 'eth_accounts':
          return connected ? [address] : [];
        case 'eth_requestAccounts':
          setConnected(true);
          return [address];
        case 'wallet_requestPermissions':
          setConnected(true);
          return [{ parentCapability: 'eth_accounts' }];
        case 'wallet_getPermissions':
          return connected ? [{ parentCapability: 'eth_accounts' }] : [];
        case 'wallet_revokePermissions':
          setConnected(false);
          return null;
        case 'wallet_switchEthereumChain': {
          const next = requireAllowed(params);
          if (next !== chainId) {
            chainId = next;
            emit('chainChanged', numberToHex(chainId));
          }
          return null;
        }
        case 'wallet_addEthereumChain':
          requireAllowed(params);
          return null;
        case 'wallet_getCapabilities':
          return {};
        default:
          return callSigner(url, method, params ?? [], chainId);
      }
    },
    on(event, listener) {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event)?.add(listener);
    },
    removeListener(event, listener) {
      listeners.get(event)?.delete(listener);
    },
  };
}
