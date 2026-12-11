/**
 * The dev wallet's JSON-RPC logic: signs on allowed chains under a per-transaction value cap and
 * forwards reads to the chain's RPC. Transport-free, so tests drive it with fake clients.
 */
import { SwitchChainError, UnsupportedProviderMethodError, UserRejectedRequestError } from 'viem';

export const REFUSED = UserRejectedRequestError.code;
export const UNSUPPORTED = UnsupportedProviderMethodError.code;
export const CHAIN_NOT_ALLOWED = SwitchChainError.code;

export class DevWalletError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

const SIGNING_METHODS = new Set(['eth_sendTransaction', 'personal_sign', 'eth_signTypedData_v4']);
const READ_METHOD = /^(eth_|web3_clientVersion$)/;
const NEVER = new Set(['eth_sign', 'eth_signTransaction', 'eth_signTypedData', 'eth_signTypedData_v3']);

const sameAddress = (a, b) => typeof a === 'string' && a.toLowerCase() === b.toLowerCase();

function parseTypedData(raw) {
  const typed = typeof raw === 'string' ? JSON.parse(raw) : raw;
  const { EIP712Domain: _domainType, ...types } = typed.types ?? {};
  return { domain: typed.domain ?? {}, types, primaryType: typed.primaryType, message: typed.message };
}

/**
 * @param {{ account: import('viem').LocalAccount, chains: Map<number, { maxValueWei: bigint, publicClient: { request: Function }, walletClient: { sendTransaction: Function } }>, audit: { record: Function } }} deps
 */
export function createDevWalletHandler({ account, chains, audit }) {
  const address = account.address;

  function requireChain(chainId) {
    const entry = chains.get(chainId);
    if (!entry) throw new DevWalletError(CHAIN_NOT_ALLOWED, `Dev wallet refused: chain ${chainId} is not allowed`);
    return entry;
  }

  function requireOwnAddress(candidate) {
    if (candidate !== undefined && !sameAddress(candidate, address)) {
      throw new DevWalletError(REFUSED, `Dev wallet refused: ${candidate} is not the dev wallet address`);
    }
  }

  async function sign(method, params, chainId) {
    const chain = requireChain(chainId);
    if (method === 'eth_sendTransaction') {
      const tx = params[0] ?? {};
      requireOwnAddress(tx.from);
      const value = BigInt(tx.value ?? 0);
      if (value > chain.maxValueWei) {
        throw new DevWalletError(
          REFUSED,
          `Dev wallet refused: value ${value} wei is above the cap for chain ${chainId}`,
        );
      }
      const hash = await chain.walletClient.sendTransaction({
        account,
        to: tx.to,
        data: tx.data,
        value,
        gas: tx.gas === undefined ? undefined : BigInt(tx.gas),
      });
      return { result: hash, detail: { to: tx.to, value, hash } };
    }
    if (method === 'personal_sign') {
      const [message, signer] = params;
      requireOwnAddress(signer);
      const signature = await account.signMessage({
        message: typeof message === 'string' && message.startsWith('0x') ? { raw: message } : message,
      });
      return { result: signature, detail: {} };
    }
    const [signer, raw] = params;
    requireOwnAddress(signer);
    const typed = parseTypedData(raw);
    if (typed.domain.chainId !== undefined) requireChain(Number(typed.domain.chainId));
    const signature = await account.signTypedData(typed);
    return {
      result: signature,
      detail: { primaryType: typed.primaryType, verifyingContract: typed.domain.verifyingContract },
    };
  }

  /** Handles one request from an already origin-checked caller. Throws {@link DevWalletError} or an RPC error. */
  return async function handle({ method, params = [], chainId, origin }) {
    if (method === 'dev_wallet_info') return { address, chainIds: [...chains.keys()] };
    if (SIGNING_METHODS.has(method)) {
      try {
        const { result, detail } = await sign(method, params, chainId);
        audit.record({ origin, method, chainId, outcome: 'signed', ...detail });
        return result;
      } catch (error) {
        const refused = error instanceof DevWalletError;
        const reason = error.shortMessage ?? error.message;
        audit.record({ origin, method, chainId, outcome: refused ? 'refused' : 'error', reason });
        throw error;
      }
    }
    if (NEVER.has(method) || !READ_METHOD.test(method)) {
      audit.record({ origin, method, chainId, outcome: 'refused', reason: 'unsupported method' });
      throw new DevWalletError(UNSUPPORTED, `Dev wallet does not support ${method}`);
    }
    return requireChain(chainId).publicClient.request({ method, params });
  };
}
