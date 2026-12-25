import { encodeFunctionData, parseAbi, type Address } from 'viem';
import {
  ChainKeys,
  IndeterminateOutcomeError,
  type EvmRawTransaction,
  type HederaChainKey,
  type HederaSpokeChainConfig,
  type Hex,
  type Result,
  type WalletProviderSlot,
} from '@sodax/types';
import type { ConfigService } from '../../shared/config/ConfigService.js';
import { checkHederaDestination, findHederaHtsToken, type HederaDestinationReadiness } from '../../delivery/hedera.js';
import { getEvmViemChain } from '../../shared/utils/constant-utils.js';
import { pollUntil } from '../../shared/utils/pollUntil.js';
import type { EvmSpokeService } from './EvmSpokeService.js';
import { TRANSACTION_REVERTED_MESSAGE } from '../../shared/services/spoke/evm-receipt.js';

export {
  HEDERA_DEFAULT_MIRROR_NODE_URL,
  hederaTokenId,
  type HederaDestinationReadiness,
} from '../../delivery/hedera.js';

/** How long `requestAssociation` waits for the mirror node to show an association that landed on-chain. */
const MIRROR_SYNC_TIMEOUT_MS = 30_000;
const MIRROR_SYNC_INTERVAL_MS = 2_000;

/** Hedera refuses any transaction whose gas limit exceeds this, whatever the block gas limit reports. */
const HEDERA_MAX_TX_GAS = 15_000_000n;

/** HIP-719: every HTS token answers `associate()` at its own address, for `msg.sender` and that token only. */
const hip719Abi = parseAbi(['function associate() returns (uint256)']);

/** Associate exactly `token` with `srcAddress`, which signs. */
export type RequestHederaAssociationParams<Raw extends boolean> = {
  srcAddress: Address;
  token: string;
} & WalletProviderSlot<HederaChainKey, Raw>;

/** The unsigned `associate()` call in raw mode, else the hash of the mined association. */
export type RequestHederaAssociationReturnType<Raw extends boolean> = Raw extends true ? EvmRawTransaction : Hex;

/**
 * Hedera HTS token associations. Hedera deposits and messages ride the shared {@link EvmSpokeService};
 * this covers what an EVM chain does not have: an account must be associated with an HTS token to hold it.
 */
export class HederaSpokeService {
  private readonly config: ConfigService;
  private readonly evm: EvmSpokeService;

  constructor(config: ConfigService, evm: EvmSpokeService) {
    this.config = config;
    this.evm = evm;
  }

  private get chainConfig(): HederaSpokeChainConfig {
    return this.config.getChainConfig(ChainKeys.HEDERA_MAINNET);
  }

  /** Whether receiving `token` needs an association: every listed HTS token does, native HBAR does not. */
  public requiresAssociation(token: string): boolean {
    return this.findHtsToken(token) !== undefined;
  }

  /**
   * Whether `address` can receive `token` from a release, checked before the hub burns it: an HTS token needs an
   * existing association, no freeze, and KYC where the token requires it.
   *
   * @throws On a token outside the Hedera list or a failed mirror-node read.
   */
  public async checkDestination(params: { address: string; token: string }): Promise<HederaDestinationReadiness> {
    return checkHederaDestination(this.chainConfig, params);
  }

  /**
   * Associates `token` with `srcAddress` through HIP-719 `associate()`; resolves once mined and visible on the mirror
   * node, or when the mirror-node wait runs out.
   *
   * @throws {IndeterminateOutcomeError} With the hash when the receipt could not be read. Check it before signing
   * again: each association costs a fee.
   */
  public async requestAssociation<Raw extends boolean>(
    params: RequestHederaAssociationParams<Raw>,
  ): Promise<Result<RequestHederaAssociationReturnType<Raw>>> {
    try {
      const { srcAddress, token } = params;
      const hts = this.findHtsToken(token);
      if (!hts) throw new Error(`[HederaSpokeService.requestAssociation] ${token} is not a listed Hedera HTS token`);
      const tx: EvmRawTransaction = {
        from: srcAddress,
        to: hts.address,
        value: 0n,
        data: encodeFunctionData({ abi: hip719Abi, functionName: 'associate' }),
      };
      if (params.raw === true) {
        return { ok: true, value: tx satisfies EvmRawTransaction as RequestHederaAssociationReturnType<Raw> };
      }

      const gas = await this.associationGasLimit(tx);
      const hash = await params.walletProvider.sendTransaction(tx, {
        expectedChainId: getEvmViemChain(ChainKeys.HEDERA_MAINNET).id,
        ...(gas !== undefined && { gas }),
      });
      const unknown = (cause: unknown) =>
        new IndeterminateOutcomeError(`[HederaSpokeService.requestAssociation] outcome of ${hash} is unknown`, {
          txHash: hash,
          cause,
        });
      const { pollingIntervalMs, maxTimeoutMs } = this.chainConfig.pollingConfig;
      const receipt = await this.evm.waitForTransactionReceipt({
        chainKey: ChainKeys.HEDERA_MAINNET,
        txHash: hash,
        pollingIntervalMs,
        maxTimeoutMs,
      });
      if (!receipt.ok) throw unknown(receipt.error);
      if (receipt.value.status === 'failure') {
        if (receipt.value.error.message !== TRANSACTION_REVERTED_MESSAGE) throw unknown(receipt.value.error);
        throw new Error(`[HederaSpokeService.requestAssociation] association ${hash} failed`, {
          cause: receipt.value.error,
        });
      }
      if (receipt.value.status !== 'success') throw unknown(receipt.value.error);

      await this.waitForMirrorAssociation(srcAddress, token);
      return { ok: true, value: hash satisfies Hex as RequestHederaAssociationReturnType<Raw> };
    } catch (error) {
      return { ok: false, error };
    }
  }

  /**
   * Hedera's own estimate plus 20%, capped at its per-transaction limit, so a browser wallet does not
   * substitute its own: MetaMask's for an HTS call is refused by the relay. `undefined` leaves it to the wallet.
   */
  private async associationGasLimit(tx: EvmRawTransaction): Promise<bigint | undefined> {
    try {
      const estimate = await this.evm.estimateGas({ tx, chainKey: ChainKeys.HEDERA_MAINNET });
      const buffered = (estimate * 6n) / 5n;
      return buffered > HEDERA_MAX_TX_GAS ? HEDERA_MAX_TX_GAS : buffered;
    } catch (error) {
      this.config.logger.warn('[HederaSpokeService.requestAssociation] gas estimate failed; the wallet estimates', {
        error,
      });
      return undefined;
    }
  }

  /** The mirror node trails consensus by a few seconds; a check read in that gap would ask to associate again. */
  private async waitForMirrorAssociation(address: string, token: string): Promise<void> {
    await pollUntil(
      async () => {
        const readiness = await this.checkDestination({ address, token }).catch(() => undefined);
        if (readiness === undefined) return undefined;
        return readiness.ready || readiness.reason !== 'not_associated' ? true : undefined;
      },
      { timeoutMs: MIRROR_SYNC_TIMEOUT_MS, intervalMs: MIRROR_SYNC_INTERVAL_MS },
    );
  }

  /** A listed non-native HTS token, with its `0.0.N` id, or `undefined`. */
  private findHtsToken(token: string): { id: string; address: Address } | undefined {
    return findHederaHtsToken(this.chainConfig, token);
  }
}
