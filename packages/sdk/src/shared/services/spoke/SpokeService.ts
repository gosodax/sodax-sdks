import {
  decodeAbiParameters,
  encodeFunctionData,
  fromRlp,
  hexToBigInt,
  isHex,
  pad,
  toEventSelector,
  toHex,
  toRlp,
  type Address,
  type TransactionReceipt,
} from 'viem';
import {
  HUB_CHAIN_KEY,
  type Hex,
  type BitcoinChainKey,
  type HubChainKey,
  type WalletProviderSlot,
  type InjectiveChainKey,
  type NearChainKey,
  type SolanaChainKey,
  type SonicChainKey,
  type SpokeChainKey,
  type StellarChainKey,
  type StacksChainKey,
  type SuiChainKey,
  type TronChainKey,
  type XrpChainKey,
  type MonadChainKey,
  type TonChainKey,
  type ZcashChainKey,
  type CardanoChainKey,
  getChainType,
  type EvmSpokeOnlyChainKey,
  type GetEstimateGasReturnType,
  getIntentRelayChainId,
  getMpcRelayChainInfo,
  MpcRelayChainMap,
  type MpcRelayChainKey,
  type TxReturnType,
  type DepositReturnType,
  type SendMessageReturnType,
  type Result,
} from '@sodax/types';
import type { WalletBalanceMap } from './balance-utils.js';
import { assetManagerAbi } from '../../abis/index.js';
import type { ReleaseRecipientReadiness } from '../../../delivery/Delivery.js';
import { delivery } from '../../../delivery/index.js';
import { notifyRelayOfHubRelease, readHubReleaseRecord, waitForPaidHubRelease } from '../mpcRelay/hubRelease.js';
import { encodeAddress, encodeTokenIdentifier } from '../../utils/shared-utils.js';
import type { StacksSpokeService } from '../../../chains/stacks/StacksSpokeService.js';
import type { BitcoinSpokeService } from '../../../chains/bitcoin/BitcoinSpokeService.js';
import type { NearSpokeService } from '../../../chains/near/NearSpokeService.js';
import { SonicSpokeService } from './SonicSpokeService.js';
import type { SuiSpokeService } from '../../../chains/sui/SuiSpokeService.js';
import type { StellarSpokeService } from '../../../chains/stellar/StellarSpokeService.js';
import type { SolanaSpokeService } from '../../../chains/solana/SolanaSpokeService.js';
import type { EvmSpokeService } from '../../../chains/evm/EvmSpokeService.js';
import type { InjectiveSpokeService } from '../../../chains/injective/InjectiveSpokeService.js';
import type { TronSpokeService } from '../../../chains/tron/TronSpokeService.js';
import type { XrpSpokeService } from '../../../chains/xrp/XrpSpokeService.js';
import type { HederaSpokeService } from '../../../chains/evm/HederaSpokeService.js';
import type { MonadSpokeService } from '../../../chains/evm/MonadSpokeService.js';
import type { TonSpokeService } from '../../../chains/ton/TonSpokeService.js';
import type { ZcashSpokeService } from '../../../chains/zcash/ZcashSpokeService.js';
import type { CardanoSpokeService } from '../../../chains/cardano/CardanoSpokeService.js';
import { isHubChainKeyType, isMpcRelayChainKeyType } from '../../guards.js';
import type { SodaxErrorContext, SodaxFeature } from '../../../errors/codes.js';
import { type FeatureInvariant, sodaxInvariant } from '../../../errors/invariant.js';
import type { ConfigService } from '../../config/ConfigService.js';
import type { EvmHubProvider } from '../../entities/EvmHubProvider.js';
import type {
  DepositParams,
  EstimateGasParams,
  GetDepositParams,
  GetBalanceParams,
  GetBalancesParams,
  SendMessageParams,
  VerifySimulationParams,
  WalletSimulationParams,
  WaitForTxReceiptParams,
  WaitForTxReceiptReturnType,
  VerifyTxHashParams,
  SpokeIsAllowanceValidParams,
  SpokeApproveParams,
  ApprovalTxs,
  SettleParams,
  SettlementDirection,
  SettlementFailure,
  StatusSourceChainKey,
} from '../../types/spoke-types.js';
import type { MpcWithdrawalSettlement, Settlement, TxHashPair } from '../../types/types.js';
import { relayTxAndWaitPacket, submitTransaction } from '../intentRelay/IntentRelayApiService.js';
import type {
  DepositRecord,
  HubRelease,
  MpcRelaySettlement,
  WithdrawalRecord,
} from '../mpcRelay/MpcRelayApiService.js';
import { EvmAssetManagerService } from '../hub/EvmAssetManagerService.js';
import { invariant } from '../../utils/tiny-invariant.js';
import type { ApprovalRequest, ChainApproval, ChainContract, ChainQuestions } from '../../chain/ChainContract.js';
import type { ChainEntries, ChainServices, ChainTypeName } from '../../chain/ChainEntry.js';
import { CHAIN_NOT_LISTED } from '../../chain/listed.js';
import { howToList } from '../../entities/listing.js';
import { throwWhereNotGiven } from '../../utils/throwWhereNotGiven.js';
import { assertSignerFor } from '../../chain/signer.js';
import { hubContract } from './hub-contract.js';

export type SpokeServiceType =
  | EvmSpokeService
  | SonicSpokeService
  | SolanaSpokeService
  | StellarSpokeService
  | SuiSpokeService
  | InjectiveSpokeService
  | StacksSpokeService
  | NearSpokeService
  | BitcoinSpokeService
  | TronSpokeService
  | XrpSpokeService
  | MonadSpokeService
  | TonSpokeService
  | ZcashSpokeService
  | CardanoSpokeService;

export type GetSpokeServiceType<C extends SpokeChainKey> = C extends EvmSpokeOnlyChainKey
  ? EvmSpokeService
  : C extends SonicChainKey
    ? SonicSpokeService
    : C extends SolanaChainKey
      ? SolanaSpokeService
      : C extends StellarChainKey
        ? StellarSpokeService
        : C extends SuiChainKey
          ? SuiSpokeService
          : C extends InjectiveChainKey
            ? InjectiveSpokeService
            : C extends StacksChainKey
              ? StacksSpokeService
              : C extends NearChainKey
                ? NearSpokeService
                : C extends BitcoinChainKey
                  ? BitcoinSpokeService
                  : C extends TronChainKey
                    ? TronSpokeService
                    : C extends XrpChainKey
                      ? XrpSpokeService
                      : C extends MonadChainKey
                        ? MonadSpokeService
                        : C extends TonChainKey
                          ? TonSpokeService
                          : C extends ZcashChainKey
                            ? ZcashSpokeService
                            : C extends CardanoChainKey
                              ? CardanoSpokeService
                              : SpokeServiceType;

const NO_ANSWERS = {
  approval: null,
  confirmBeforeRelay: null,
  withdrawalLimits: null,
  simulationEncoding: null,
  rawSender: null,
} as const;

/** The public approval params without their chain. Only the hub and EVM variants name a spender. */
type PublicApprovalParams = {
  srcChainKey: SpokeChainKey;
  token: string;
  amount: bigint;
  owner: string;
  spender?: Address;
};

export type SpokeServiceConstructorParams = {
  config: ConfigService;
  hubProvider: EvmHubProvider;
};

/** Every chain service on `sodax.spoke`, with the chain type whose entry brings it. */
const CHAIN_TYPE_OF_SERVICE: { readonly [Service in keyof ChainServices]: ChainTypeName } = {
  evm: 'evm',
  hedera: 'evm',
  monad: 'evm',
  injective: 'injective',
  sui: 'sui',
  solana: 'solana',
  stellar: 'stellar',
  bitcoin: 'bitcoin',
  near: 'near',
  stacks: 'stacks',
  tron: 'tron',
  xrp: 'xrp',
  ton: 'ton',
  zcash: 'zcash',
  cardano: 'cardano',
};

/** The message of every refusal to act on a chain whose chain type the instance was not given, with the fix. */
const notListed = (chainType: string, chainKey: SpokeChainKey): string =>
  `The chain type "${chainType}" is not in \`chains\`, and a call that acts on ${chainKey} needs it. Add it: ${howToList('chains', chainType)}`;

/** `BridgeRequest(uint256 indexed dstChainId, bytes dstAddress, bytes payload)`, emitted by the hub AssetManager. */
const BRIDGE_REQUEST_TOPIC = toEventSelector('BridgeRequest(uint256,bytes,bytes)');

/** Narrows a hub tx's releases to one chain; `recipient` is hub-encoded (`encodeRecipient`), `amount` in spoke decimals. */
export type HubReleaseSelector = { recipient?: Hex; amount?: bigint };

export type SettleHubReleaseParams = {
  hubTxHash: string;
  dstChainKey: SpokeChainKey;
  timeout?: number;
} & HubReleaseSelector;

type HubReleaseLog = TransactionReceipt['logs'][number];

/** A release log with the payout its RLP transfer `[token, from, to, amount, data]` carries, unset when undecodable. */
type HubReleasePayout = { log: HubReleaseLog; recipient?: Hex; amount?: bigint };

function decodeHubReleasePayout(log: HubReleaseLog): HubReleasePayout {
  try {
    const [, payload] = decodeAbiParameters([{ type: 'bytes' }, { type: 'bytes' }], log.data);
    const transfer = fromRlp(payload, 'hex');
    const to = Array.isArray(transfer) ? transfer[2] : undefined;
    const amount = Array.isArray(transfer) ? transfer[3] : undefined;
    if (!isHex(to) || !isHex(amount)) return { log };
    return { log, recipient: to, amount: amount === '0x' ? 0n : hexToBigInt(amount) };
  } catch {
    return { log };
  }
}

/** The releases among `logs` that match `selector`; an undecodable one matches only an empty selector. */
function matchHubReleases(logs: HubReleaseLog[], { recipient, amount }: HubReleaseSelector): HubReleasePayout[] {
  return logs
    .map(decodeHubReleasePayout)
    .filter(
      payout =>
        (recipient === undefined || payout.recipient?.toLowerCase() === recipient.toLowerCase()) &&
        (amount === undefined || payout.amount === amount),
    );
}

/** Why `matches` (out of `total` releases) is not exactly one. */
function describeHubReleaseMiss(
  total: number,
  matches: HubReleasePayout[],
  { recipient, amount }: HubReleaseSelector,
): string {
  const criteria = [recipient && `recipient ${recipient}`, amount !== undefined && `amount ${amount}`].filter(Boolean);
  const wanted = criteria.length > 0 ? ` matching ${criteria.join(' ')}` : '';
  if (matches.length === 0) return `no release${wanted} among ${total}`;
  const listed = matches.map(p => `log ${p.log.logIndex}: ${p.recipient ?? '?'} ${p.amount ?? '?'}`).join(', ');
  return `${matches.length} releases${wanted} (${listed}); pass recipient and/or amount to pick one`;
}

/** An MPC record settled without its far-side tx: a relay failure, never a success keyed on the source id. */
function missingFarSideHash(detail: string): { ok: false; error: SettlementFailure } {
  return { ok: false, error: { phase: 'relay', cause: new Error(`mpc-relay: ${detail}`) } };
}

export type { ReleaseRecipientReadiness } from '../../../delivery/Delivery.js';

class SpokeServiceInstance<in Keys extends SpokeChainKey = SpokeChainKey> {
  private readonly hubProvider: EvmHubProvider;
  private readonly config: ConfigService;
  private readonly contracts: { readonly [K in SpokeChainKey]?: ChainContract<K> };

  /** Keeps the direction of `Keys` on `sodax.spoke`, which is this class without the services not listed. Only typed: it is never set. */
  declare public readonly '~actsOn': ((chainKey: Keys) => void) | undefined;

  // The chain services are set from the entries given. One whose chain type was not given throws when read.
  declare public readonly evm: EvmSpokeService; // EVM spoke chains only — use `sonic` for the hub
  public readonly sonic: SonicSpokeService;
  declare public readonly injective: InjectiveSpokeService;
  declare public readonly sui: SuiSpokeService;
  declare public readonly solana: SolanaSpokeService;
  declare public readonly stellar: StellarSpokeService;
  declare public readonly bitcoin: BitcoinSpokeService;
  declare public readonly near: NearSpokeService;
  declare public readonly stacks: StacksSpokeService;
  declare public readonly tron: TronSpokeService;
  declare public readonly xrp: XrpSpokeService;
  /** Hedera HTS token associations; Hedera deposits and messages go through `evm`. */
  declare public readonly hedera: HederaSpokeService;
  declare public readonly monad: MonadSpokeService;
  declare public readonly ton: TonSpokeService;
  declare public readonly zcash: ZcashSpokeService;
  declare public readonly cardano: CardanoSpokeService;

  /** Serves the hub alone. */
  public constructor({ config, hubProvider }: SpokeServiceConstructorParams);
  /** @internal Serves the hub and the chain types of `chains`. */
  public constructor({ config, hubProvider }: SpokeServiceConstructorParams, chains: Partial<ChainEntries>);
  public constructor({ config, hubProvider }: SpokeServiceConstructorParams, chains: Partial<ChainEntries> = {}) {
    this.config = config;
    this.hubProvider = hubProvider;
    this.sonic = new SonicSpokeService(this.config);
    let contracts: { readonly [K in SpokeChainKey]?: ChainContract<K> } = {};
    for (const entry of Object.values(chains)) {
      const connected = entry.connect(config);
      Object.assign(this, connected.services);
      contracts = { ...contracts, ...connected.contracts };
    }
    throwWhereNotGiven<ChainServices>(
      this,
      CHAIN_TYPE_OF_SERVICE,
      (name, chainType) =>
        `sodax.spoke.${name} was read, and the chain type "${chainType}" is not in \`chains\`. Add it: ${howToList('chains', chainType)}`,
    );
    this.contracts = { ...contracts, [HUB_CHAIN_KEY]: hubContract(this.sonic, hubProvider, config) };
  }

  /** Whether this instance acts on `chainKey`: the hub, and every chain of a chain type it was given. */
  public isListed(chainKey: SpokeChainKey): boolean {
    return this.contractOf(chainKey) !== undefined;
  }

  /** The contract of a listed chain. Only a key of its own counts: `constructor` is no chain. */
  private contractOf<K extends SpokeChainKey>(chainKey: K) {
    return Object.hasOwn(this.contracts, chainKey) ? this.contracts[chainKey] : undefined;
  }

  /** The chain type a call that acts on `chainKey` lacks. A listed chain lacks none, and so does a key that is no chain. */
  private missingChainType(chainKey: SpokeChainKey): string | undefined {
    const { chains } = this.config.sodaxConfig;
    if (this.isListed(chainKey) || !Object.hasOwn(chains, chainKey)) return undefined;
    return chains[chainKey].chain.type.toLowerCase();
  }

  /**
   * @internal The first refusal of a feature method that acts on `chainKey`, before any network request. Never
   * called for a destination: delivering to a chain needs no entry.
   */
  public assertListed(
    chainKey: SpokeChainKey,
    refuse: FeatureInvariant,
    context: Partial<SodaxErrorContext> & { field: string },
  ): void {
    const missing = this.missingChainType(chainKey);
    if (!missing) return;
    refuse(false, notListed(missing, chainKey), {
      ...context,
      reason: CHAIN_NOT_LISTED,
      nextAction: howToList('chains', missing),
    });
  }

  /** The contract that serves `chainKey`, which types every call on it by that key. */
  private chain<K extends SpokeChainKey>(chainKey: K): ChainContract<K> {
    const contract = this.contractOf(chainKey);
    if (contract) return contract;
    // Only an untyped caller gets past this: `getChainType` throws for a key that is not a chain, as it always did.
    const missing = this.missingChainType(chainKey);
    throw new Error(
      missing
        ? notListed(missing, chainKey)
        : `[SpokeService] No chain contract for ${chainKey} of type ${getChainType(chainKey)}`,
    );
  }

  /**
   * @internal The door from feature code into a chain: what `chainKey` answers to the contract's questions.
   * A key that is no chain answers none of them, as a chain with nothing to do.
   */
  public ask<K extends SpokeChainKey>(chainKey: K): ChainQuestions<K> {
    const contract = this.contractOf(chainKey);
    if (contract) return contract;
    const missing = this.missingChainType(chainKey);
    if (missing) throw new Error(notListed(missing, chainKey));
    return NO_ANSWERS;
  }

  public getSpokeService<C extends Keys>(chainKey: C): GetSpokeServiceType<C> {
    return this.chain(chainKey).service;
  }

  /** The chain's approval answer and the request to ask it with, for the params of a public approval method. */
  private approvalOf<K extends SpokeChainKey>(
    params: PublicApprovalParams,
  ): {
    approval: ChainApproval<K> | null;
    request: ApprovalRequest<K>;
  } {
    // The public params pick their variant by `K` in a conditional type, which hides that `srcChainKey` is `K`.
    const chainKey = params.srcChainKey as K;
    const { token, amount, owner, spender } = params;
    return { approval: this.ask(chainKey).approval, request: { chainKey, token, amount, owner, spender } };
  }

  /** Check ERC-20 allowance (EVM / hub) or Stellar trustline sufficiency. */
  public async isAllowanceValid(
    params: SpokeIsAllowanceValidParams<Keys> & { srcChainKey: Keys },
  ): Promise<Result<boolean>> {
    try {
      const { approval, request } = this.approvalOf(params);
      if (!approval) return { ok: true, value: true };
      return await approval.isGranted(request);
    } catch (error) {
      return { ok: false, error };
    }
  }

  /**
   * Approve ERC-20 (hub / EVM spoke) or request a Stellar trustline. A TetherToken-lineage stale allowance is
   * zeroed first (two signatures, last hash returned); unsigned callers needing the full plan use {@link buildApproveTxs}.
   */
  public async approve<K extends Keys, Raw extends boolean>(
    params: SpokeApproveParams<K, Raw>,
  ): Promise<Result<TxReturnType<K, Raw>>> {
    try {
      assertSignerFor(params.srcChainKey, params.walletProvider);
      const { approval, request } = this.approvalOf<K>(params);
      if (!approval) {
        return {
          ok: false,
          error: new Error('[SpokeService.approve] Only hub (Sonic), EVM spokes, and Stellar are supported'),
        };
      }
      // Every variant of the params carries `K`'s signer; the conditional type that picks the variant hides it.
      return await approval.grant(request, params as WalletProviderSlot<K, Raw>);
    } catch (error) {
      return { ok: false, error };
    }
  }

  /**
   * Unsigned approval txs. `resetTx` is present only when a stale allowance must be cleared, and must be
   * mined before `approveTx` is valid.
   */
  public async buildApproveTxs<K extends Keys>(params: SpokeApproveParams<K, true>): Promise<Result<ApprovalTxs<K>>> {
    try {
      const { approval, request } = this.approvalOf<K>(params);
      if (!approval) {
        return {
          ok: false,
          error: new Error('[SpokeService.buildApproveTxs] Only hub (Sonic), EVM spokes, and Stellar are supported'),
        };
      }
      return await approval.buildGrantTxs(request);
    } catch (error) {
      return { ok: false, error };
    }
  }

  public async estimateGas<C extends Keys>(params: EstimateGasParams<C>): Promise<Result<GetEstimateGasReturnType<C>>> {
    try {
      const value = await this.chain(params.chainKey).operations.estimateGas(params);
      return { ok: true, value };
    } catch (error) {
      return { ok: false, error };
    }
  }

  /** RLP-encodes a transfer to match the Solidity `Transfer` struct. */
  public static encodeTransfer(token: Hex, from: Hex, to: Hex, amount: bigint, data: Hex): Hex {
    // `toRlp` drops a string's first two characters unchecked, so a missing `0x` would encode other bytes.
    for (const value of [token, from, to, data]) invariant(isHex(value), `[encodeTransfer] Not a hex value: ${value}`);
    // RLP writes an integer as its shortest big-endian bytes, so zero is the empty string.
    return toRlp([token, from, to, amount === 0n ? '0x' : toHex(amount), data]);
  }
  public async simulateDeposit(params: DepositParams<Keys, boolean>): Promise<Result<boolean>> {
    try {
      if (isHubChainKeyType(params.srcChainKey)) {
        return { ok: false, error: new Error('Hub chain id is not supported for deposit simulation') };
      }

      const chainId = getIntentRelayChainId(params.srcChainKey);
      const hubAssetManager = this.hubProvider.chainConfig.addresses.assetManager;
      const { encodedToken, encodedSrcAddress } = await this.resolveSimulationEncoding(
        params.srcChainKey,
        params.token,
      );

      const payload = SpokeServiceInstance.encodeTransfer(
        encodedToken,
        encodeAddress(params.srcChainKey, params.srcAddress),
        params.to,
        params.amount,
        params.data,
      );

      return await this.simulateRecvMessage({
        target: hubAssetManager,
        srcChainId: chainId,
        srcAddress: encodedSrcAddress,
        payload,
      });
    } catch (error) {
      return { ok: false, error };
    }
  }

  private async resolveSimulationEncoding(
    srcChainKey: Exclude<SpokeChainKey, HubChainKey>,
    token: string,
  ): Promise<{ encodedToken: Hex; encodedSrcAddress: Hex }> {
    if (isMpcRelayChainKeyType(srcChainKey)) return this.readMpcSimulationEncoding(srcChainKey, token);
    const assetManager = this.config.getChainConfig(srcChainKey).addresses.assetManager;
    const { simulationEncoding } = this.ask(srcChainKey);
    if (simulationEncoding) return simulationEncoding(token, assetManager);
    return {
      // Token identifiers on NEAR/INJECTIVE are not addresses — recipient validation stays on the address leg only.
      encodedToken: encodeTokenIdentifier(srcChainKey, token),
      encodedSrcAddress: encodeAddress(srcChainKey, assetManager),
    };
  }

  /** The MPC relay mints under placeholder ids that only the hub records, so they are read from it. */
  private async readMpcSimulationEncoding(
    srcChainKey: MpcRelayChainKey,
    token: string,
  ): Promise<{ encodedToken: Hex; encodedSrcAddress: Hex }> {
    const hubAsset = this.config.getSpokeTokenFromOriginalAssetAddress(srcChainKey, token)?.hubAsset;
    invariant(hubAsset, `Hub asset not found for token ${token} on ${srcChainKey}`);
    const { publicClient, chainConfig } = this.hubProvider;
    const { assetManager } = chainConfig.addresses;
    const [{ spokeAddress }, encodedSrcAddress] = await Promise.all([
      EvmAssetManagerService.getAssetInfo(hubAsset, assetManager, publicClient),
      publicClient.readContract({
        address: assetManager,
        abi: assetManagerAbi,
        functionName: 'spokeAssetManager',
        args: [getIntentRelayChainId(srcChainKey)],
      }),
    ]);
    return { encodedToken: spokeAddress, encodedSrcAddress };
  }

  /** Simulates receiving a message without signature verification; `simulateRecvMessage` always reverts with 'Simulation completed'. */
  public async simulateRecvMessage(params: WalletSimulationParams): Promise<Result<boolean>> {
    try {
      const result = await this.hubProvider.publicClient.call({
        to: params.target,
        data: encodeFunctionData({
          abi: [
            {
              name: 'simulateRecvMessage',
              type: 'function',
              stateMutability: 'nonpayable',
              inputs: [
                { name: 'srcChainId', type: 'uint256' },
                { name: 'srcAddress', type: 'bytes' },
                { name: 'payload', type: 'bytes' },
              ],
              outputs: [],
            },
          ],
          functionName: 'simulateRecvMessage',
          args: [params.srcChainId, params.srcAddress, params.payload],
        }),
      });

      this.config.logger.warn('simulateRecvMessage did not revert as expected', { result });
      return {
        ok: false,
        error: new Error('Function should have reverted with "Simulation completed"'),
      };
    } catch (error: unknown) {
      if (error instanceof Error && error.message?.includes('Simulation completed')) {
        this.config.logger.warn('simulateRecvMessage completed successfully with expected revert');
        return { ok: true, value: true };
      }

      this.config.logger.error('simulateRecvMessage failed with unexpected error', error);
      return { ok: false, error };
    }
  }

  public async deposit<K extends Keys, R extends boolean>(
    params: DepositParams<K, R>,
  ): Promise<Result<DepositReturnType<K, R>>> {
    try {
      const chain = this.chain(params.srcChainKey);
      const { settlement } = chain;
      if (settlement.via === 'intentRelay' || (settlement.via === 'mpcRelay' && settlement.simulatesDeposit)) {
        const verify = await this.verifyDepositSimulation(params);
        if (!verify.ok) return verify;
      }
      const value = await chain.operations.deposit(params);
      return { ok: true, value };
    } catch (error) {
      return { ok: false, error };
    }
  }

  public async verifyDepositSimulation<C extends Keys, R extends boolean>(
    params: DepositParams<C, R>,
  ): Promise<Result<void>> {
    try {
      if (!params.skipSimulation) {
        const result = await this.simulateDeposit(params);
        if (!result.ok) return result;
        if (!result.value) {
          return { ok: false, error: new Error('SIMULATION_FAILED') };
        }
      }
      return { ok: true, value: undefined };
    } catch (error) {
      return { ok: false, error };
    }
  }

  /**
   * Balance of the token in the spoke chain asset manager. Tron and XRPL have no asset-manager read:
   * their spokes return the balance `srcAddress` holds.
   */
  public async getDeposit<C extends Keys>(params: GetDepositParams<C>): Promise<Result<bigint>> {
    try {
      const value = await this.chain(params.srcChainKey).operations.getDeposit(params);
      return { ok: true, value };
    } catch (error) {
      return { ok: false, error };
    }
  }

  /** `srcAddress`'s own wallet balance of a token in smallest units (unlike {@link getDeposit}, not the asset manager). */
  public async getWalletBalance<C extends Keys>(params: GetBalanceParams<C>): Promise<Result<bigint>> {
    try {
      const value = await this.chain(params.srcChainKey).operations.getWalletBalance(params);
      return { ok: true, value };
    } catch (error) {
      return { ok: false, error };
    }
  }

  /**
   * Multi-token {@link getWalletBalance}. An unreadable token is logged and reported as `0n`; fails only when the
   * whole batch is unusable (invalid chain, a shared round-trip failed, or no token could be read).
   */
  public async getWalletBalances<C extends Keys>(params: GetBalancesParams<C>): Promise<Result<WalletBalanceMap>> {
    try {
      const value = await this.chain(params.srcChainKey).operations.getWalletBalances(params);
      return { ok: true, value };
    } catch (error) {
      return { ok: false, error };
    }
  }

  /** Sends a message via the spoke connection contract to the user's hub wallet, which executes its payload. */
  public async sendMessage<K extends Keys, Raw extends boolean>(
    params: SendMessageParams<K, Raw>,
  ): Promise<Result<SendMessageReturnType<K, Raw>>> {
    try {
      const chain = this.chain(params.srcChainKey);
      if (chain.settlement.via === 'hub') {
        const value = await chain.operations.sendMessage(params);
        return { ok: true, value };
      }

      const srcAddress = encodeAddress(params.srcChainKey, params.srcAddress);

      if (!params.skipSimulation) {
        const result = await this.simulateRecvMessage({
          target: params.dstAddress,
          srcChainId: getIntentRelayChainId(params.srcChainKey),
          srcAddress,
          payload: params.payload,
        });
        if (!result.ok) return result;
        if (!result.value) {
          return { ok: false, error: new Error('SIMULATION_FAILED') };
        }
      }

      if (chain.settlement.via === 'intentRelay') {
        const verify = await this.verifySimulation(params);
        if (!verify.ok) return verify;
      }
      const value = await chain.operations.sendMessage(params);
      return { ok: true, value };
    } catch (error) {
      return { ok: false, error };
    }
  }

  public async verifySimulation<K extends Keys, Raw extends boolean>(
    params: VerifySimulationParams<K, Raw>,
  ): Promise<Result<void>> {
    try {
      if (!params.skipSimulation) {
        const srcAddress = encodeAddress(params.srcChainKey, params.srcAddress);

        const result = await this.simulateRecvMessage({
          target: params.dstAddress,
          srcChainId: getIntentRelayChainId(params.srcChainKey),
          srcAddress,
          payload: params.payload,
        });
        if (!result.ok) return result;
        if (!result.value) {
          return { ok: false, error: new Error('SIMULATION_FAILED') };
        }
      }
      return { ok: true, value: undefined };
    } catch (error) {
      return { ok: false, error };
    }
  }

  /** Max withdrawable limit for a token. */
  public async getLimit(token: string, chainId: Keys): Promise<Result<bigint>> {
    try {
      const { withdrawalLimits } = this.ask(chainId);
      if (!withdrawalLimits) return { ok: false, error: new Error(`getLimit not supported for ${chainId} chain`) };
      return { ok: true, value: await withdrawalLimits.getLimit(token, chainId) };
    } catch (error) {
      return { ok: false, error };
    }
  }

  /** Currently available withdrawable amount for a token. */
  public async getAvailable(token: string, chainId: Keys): Promise<Result<bigint>> {
    try {
      const { withdrawalLimits } = this.ask(chainId);
      if (!withdrawalLimits) return { ok: false, error: new Error(`getAvailable not supported for ${chainId} chain`) };
      return { ok: true, value: await withdrawalLimits.getAvailable(token, chainId) };
    } catch (error) {
      return { ok: false, error };
    }
  }

  /** Confirms the tx on its own chain where the chain asks for that before a relay; others are assumed to exist. */
  public async verifyTxHash(params: VerifyTxHashParams<Keys>): Promise<Result<boolean>> {
    try {
      const { confirmBeforeRelay } = this.ask(params.chainKey);
      if (!confirmBeforeRelay) return { ok: true, value: true };
      // Not awaited: a receipt read that throws rejects this call, as it always has.
      return confirmBeforeRelay({ txHash: params.txHash, chainKey: params.chainKey });
    } catch (error) {
      return { ok: false, error };
    }
  }

  /**
   * {@link submitHubRelease Submit} the release a hub tx sends to an MPC-relay chain, then {@link waitForHubRelease wait}
   * for the payout. Pass one object to pick a release by `recipient`/`amount` when the tx sends several to that chain.
   */
  public async settleHubRelease(params: SettleHubReleaseParams): Promise<Result<TxHashPair, SettlementFailure>>;
  public async settleHubRelease(
    hubTxHash: string,
    dstChainKey: SpokeChainKey,
    timeout?: number,
  ): Promise<Result<TxHashPair, SettlementFailure>>;
  public async settleHubRelease(
    paramsOrHubTxHash: SettleHubReleaseParams | string,
    positionalDstChainKey?: SpokeChainKey,
    positionalTimeout?: number,
  ): Promise<Result<TxHashPair, SettlementFailure>> {
    const {
      hubTxHash,
      dstChainKey,
      timeout,
      recipient,
      amount,
    }: Partial<SettleHubReleaseParams> & { hubTxHash: string } =
      typeof paramsOrHubTxHash === 'string'
        ? { hubTxHash: paramsOrHubTxHash, dstChainKey: positionalDstChainKey, timeout: positionalTimeout }
        : paramsOrHubTxHash;
    if (!dstChainKey || !isMpcRelayChainKeyType(dstChainKey)) {
      return { ok: false, error: { phase: 'relay', cause: new Error(`${dstChainKey} is not an MPC-relay chain`) } };
    }
    const release = await this.submitHubRelease({ hubTxHash, dstChainKey, recipient, amount });
    if (!release.ok) return release;
    return this.waitForHubRelease({ release: release.value, timeout });
  }

  /**
   * Notifies the MPC relay, which does not watch the hub, of the release a hub tx sends to `dstChainKey`; waits for the
   * hub tx only. When the tx sends several, `recipient` and/or `amount` must single one out.
   */
  public async submitHubRelease({
    hubTxHash,
    dstChainKey,
    ...selector
  }: {
    hubTxHash: string;
    dstChainKey: MpcRelayChainKey;
  } & HubReleaseSelector): Promise<Result<HubRelease, SettlementFailure>> {
    try {
      const matched = await this.matchConfirmedHubReleases({ hubTxHash, dstChainKey, selector });
      if (!matched.ok) return matched;
      const { matches, total } = matched.value;
      const [match] = matches;
      if (matches.length !== 1 || !match) {
        return missingFarSideHash(
          `hub tx ${hubTxHash} to ${dstChainKey}: ${describeHubReleaseMiss(total, matches, selector)}`,
        );
      }
      return await this.notifyHubRelease(this.toHubRelease({ hubTxHash, logIndex: match.log.logIndex, dstChainKey }));
    } catch (error) {
      return { ok: false, error: { phase: 'relay', cause: error } };
    }
  }

  /**
   * Like {@link submitHubRelease}, but notifies every release the hub tx sends to `dstChainKey` that matches
   * `recipient`/`amount` (all of them without either) and returns them all; fails only when none matches.
   */
  public async submitHubReleases({
    hubTxHash,
    dstChainKey,
    ...selector
  }: {
    hubTxHash: string;
    dstChainKey: MpcRelayChainKey;
  } & HubReleaseSelector): Promise<Result<HubRelease[], SettlementFailure>> {
    try {
      const matched = await this.matchConfirmedHubReleases({ hubTxHash, dstChainKey, selector });
      if (!matched.ok) return matched;
      const { matches, total } = matched.value;
      if (matches.length === 0) {
        return missingFarSideHash(
          `hub tx ${hubTxHash} to ${dstChainKey}: ${describeHubReleaseMiss(total, matches, selector)}`,
        );
      }
      const releases: HubRelease[] = [];
      for (const { log } of matches) {
        const notified = await this.notifyHubRelease(
          this.toHubRelease({ hubTxHash, logIndex: log.logIndex, dstChainKey }),
        );
        if (!notified.ok) return notified;
        releases.push(notified.value);
      }
      return { ok: true, value: releases };
    } catch (error) {
      return { ok: false, error: { phase: 'relay', cause: error } };
    }
  }

  /** Waits for the hub tx to confirm, then picks its releases to `dstChainKey` that match `selector`. */
  private async matchConfirmedHubReleases({
    hubTxHash,
    dstChainKey,
    selector,
  }: {
    hubTxHash: string;
    dstChainKey: MpcRelayChainKey;
    selector: HubReleaseSelector;
  }): Promise<Result<{ matches: HubReleasePayout[]; total: number }, SettlementFailure>> {
    const receipt = await this.hubProvider.publicClient.waitForTransactionReceipt({ hash: hubTxHash as Hex });
    if (receipt.status !== 'success') {
      return { ok: false, error: { phase: 'verification', cause: new Error(`hub tx ${hubTxHash} reverted`) } };
    }
    const logs = this.hubReleaseLogs(receipt.logs, dstChainKey);
    return { ok: true, value: { matches: matchHubReleases(logs, selector), total: logs.length } };
  }

  private async notifyHubRelease(release: HubRelease): Promise<Result<HubRelease, SettlementFailure>> {
    const submitted = await notifyRelayOfHubRelease(this.config, release);
    if (!submitted.ok) return { ok: false, error: { phase: 'relay', cause: submitted.error } };
    return { ok: true, value: release };
  }

  /**
   * Submit a hub tx to the intent relay without waiting: the leg after an MPC-relay deposit's hub mint, which no
   * relay knows of. Idempotent; `bridge.getDetailedStatus` with `dstChainKey` reads the delivery.
   */
  public async submitHubDelivery(hubTxHash: string): Promise<Result<void, SettlementFailure>> {
    try {
      const chainId = getIntentRelayChainId(this.hubProvider.chainConfig.chain.key).toString();
      const submitted = await submitTransaction(
        { action: 'submit', params: { chain_id: chainId, tx_hash: hubTxHash } },
        this.config.relay.relayerApiEndpoint,
      );
      if (!submitted.ok) return { ok: false, error: { phase: 'relay', cause: submitted.error } };
      return { ok: true, value: undefined };
    } catch (error) {
      return { ok: false, error: { phase: 'relay', cause: error } };
    }
  }

  /** One read of a release's record. It notifies nothing; the release is paid once `txs.release` is set. */
  public async getHubReleaseRecord(release: HubRelease): Promise<Result<DepositRecord>> {
    try {
      return await readHubReleaseRecord(this.config, release);
    } catch (error) {
      return { ok: false, error };
    }
  }

  /** Wait until a {@link submitHubRelease submitted} release is paid, re-notifying it while it is not. */
  public async waitForHubRelease({
    release,
    timeout,
  }: {
    release: HubRelease;
    timeout?: number;
  }): Promise<Result<TxHashPair, SettlementFailure>> {
    try {
      const released = await waitForPaidHubRelease(this.config, release, timeout);
      if (!released.ok) return { ok: false, error: { phase: 'relay', cause: released.error } };
      const payout = released.value.txs?.release?.hash;
      if (!payout) return missingFarSideHash(`release from hub tx ${release.hubTxHash} settled without a payout tx`);
      return { ok: true, value: { srcChainTxHash: release.hubTxHash, dstChainTxHash: payout } };
    } catch (error) {
      return { ok: false, error: { phase: 'relay', cause: error } };
    }
  }

  /**
   * One read of the release a hub tx sends to an MPC-relay chain, or `undefined` when it sends none. Notifies
   * nothing; the record stays unpaid until `txs.release` is set.
   */
  public async getHubRelease(hubTxHash: string): Promise<Result<DepositRecord> | undefined> {
    try {
      const receipt = await this.hubProvider.publicClient.getTransactionReceipt({ hash: hubTxHash as Hex });
      for (const chainKey of Object.keys(MpcRelayChainMap) as MpcRelayChainKey[]) {
        const requests = this.hubReleaseLogs(receipt.logs, chainKey);
        const [request] = requests;
        if (!request) continue;
        if (requests.length > 1) {
          return { ok: false, error: new Error(`hub tx ${hubTxHash} has ${requests.length} releases to ${chainKey}`) };
        }
        return await this.getHubReleaseRecord(
          this.toHubRelease({ hubTxHash, logIndex: request.logIndex, dstChainKey: chainKey }),
        );
      }
      return undefined;
    } catch (error) {
      return { ok: false, error };
    }
  }

  private hubReleaseLogs(logs: TransactionReceipt['logs'], dstChainKey: MpcRelayChainKey): TransactionReceipt['logs'] {
    const assetManager = this.hubProvider.chainConfig.addresses.assetManager.toLowerCase();
    const dstChainTopic = pad(toHex(getMpcRelayChainInfo(dstChainKey).chainId), { size: 32 });
    return logs.filter(
      log =>
        log.address.toLowerCase() === assetManager &&
        log.topics[0] === BRIDGE_REQUEST_TOPIC &&
        log.topics[1]?.toLowerCase() === dstChainTopic,
    );
  }

  private toHubRelease({ hubTxHash, logIndex, dstChainKey }: Omit<HubRelease, 'hubChainId'>): HubRelease {
    return { dstChainKey, hubChainId: String(this.hubProvider.chainConfig.chain.chainId), hubTxHash, logIndex };
  }

  /**
   * Whether a release to `recipient` would be accepted; a refused one fails after the hub has burned the funds. A
   * refusal carries a `<chain>-<reason>` code, and a failed read throws.
   *
   * @param params - `recipient` is hub-encoded; `amount` and `maxAmount` are in the spoke token's decimals.
   */
  public async checkReleaseRecipient({
    chainKey,
    recipient,
    token,
    amount,
    maxAmount,
  }: {
    chainKey: SpokeChainKey;
    recipient: Hex;
    token: string;
    amount: bigint;
    maxAmount?: bigint;
  }): Promise<ReleaseRecipientReadiness> {
    return delivery[getChainType(chainKey)].checkRecipient({
      config: this.config,
      chainKey,
      recipient,
      token,
      amount,
      maxAmount,
    });
  }

  /**
   * @internal Whether a recipient on `chainKey` holds the grant its chain asks of an account before it can receive,
   * or `undefined` where the chain asks for none. Core reads it, so a destination needs no entry.
   */
  public async readReceiptGrant({
    chainKey,
    ...request
  }: {
    chainKey: SpokeChainKey;
    owner: string;
    token: string;
    amount: bigint;
  }): Promise<Result<boolean> | undefined> {
    const { chains } = this.config.sodaxConfig;
    const read = Object.hasOwn(chains, chainKey) ? delivery[chains[chainKey].chain.type].receiptGrant : null;
    if (!read) return undefined;
    try {
      return { ok: true, value: await read({ config: this.config, ...request }) };
    } catch (error) {
      return { ok: false, error };
    }
  }

  /** {@link checkReleaseRecipient}, refusing with `VALIDATION_FAILED` and `context.reason` set to the refusal code. */
  public async assertReleaseRecipientReady({
    feature,
    context,
    ...params
  }: Parameters<SpokeService['checkReleaseRecipient']>[0] & {
    feature: SodaxFeature;
    context?: Partial<SodaxErrorContext>;
  }): Promise<void> {
    const readiness = await this.checkReleaseRecipient(params);
    if (readiness.ready) return;
    sodaxInvariant(false, readiness.message, { feature, context: { ...context, reason: readiness.reason } });
  }

  /** The MPC-relay settlement service for a chain, or `undefined` when it rides the intent relay. */
  private getMpcRelayService(chainKey: SpokeChainKey): MpcRelaySettlement | undefined {
    return isMpcRelayChainKeyType(chainKey) ? this.getMpcRelaySettlement(chainKey) : undefined;
  }

  private getMpcRelaySettlement(chainKey: MpcRelayChainKey): MpcRelaySettlement {
    const { settlement } = this.chain(chainKey);
    if (settlement.via === 'mpcRelay') return settlement.relay;
    // Falling through to the intent relay would submit a packet nothing is waiting for.
    const scope = getChainType(chainKey) === 'EVM' ? 'SpokeService.settle' : 'SpokeService';
    throw new Error(`[${scope}] no MPC relay settlement service for chain ${chainKey}`);
  }

  /** One read of an inbound MPC-relay deposit's record, or `undefined` when the chain rides the intent relay. */
  public async getMpcRelayDeposit(
    chainKey: StatusSourceChainKey<Keys>,
    tx: string,
  ): Promise<Result<DepositRecord> | undefined> {
    return this.getMpcRelayService(chainKey)?.getDepositRecord(tx);
  }

  /** Notify the MPC relay of a broadcast deposit without waiting for it to land. */
  public async submitMpcDeposit({
    chainKey,
    txHash,
  }: {
    chainKey: Keys & MpcRelayChainKey;
    txHash: string;
  }): Promise<Result<void>> {
    try {
      return await this.getMpcRelaySettlement(chainKey).submitDeposit(txHash);
    } catch (error) {
      return { ok: false, error };
    }
  }

  /** One read of an MPC-relay withdraw-auth's record, by the trackingId it was submitted under. */
  public async getMpcRelayWithdrawal({
    chainKey,
    trackingId,
  }: {
    chainKey: Keys & MpcRelayChainKey;
    trackingId: string;
  }): Promise<Result<WithdrawalRecord>> {
    try {
      return await this.getMpcRelaySettlement(chainKey).getWithdrawalRecord(trackingId);
    } catch (error) {
      return { ok: false, error };
    }
  }

  /**
   * Wait for a spoke action to settle: the source leg to the hub, then (with `dstChainKey`) the hub tx out to it, each
   * via the MPC relay for MPC chains, else the intent relay. Returns the far-side hash beside the source tx or trackingId.
   */
  public async settle<K extends Keys, D extends SettlementDirection>(
    params: SettleParams<K, D>,
  ): Promise<Result<Settlement<K, D>, SettlementFailure>> {
    // The outcome's shape follows chainKey and direction, which the union below cannot carry.
    return (await this.settleAny(params)) satisfies Result<
      TxHashPair | MpcWithdrawalSettlement,
      SettlementFailure
    > as Result<Settlement<K, D>, SettlementFailure>;
  }

  private async settleAny(
    params: SettleParams<Keys>,
  ): Promise<Result<TxHashPair | MpcWithdrawalSettlement, SettlementFailure>> {
    const { chainKey, tx, direction, relayData, timeout } = params;
    const hubChainKey = this.hubProvider.chainConfig.chain.key;
    // The hub is not a destination leg, and a withdraw-auth back to its own MPC chain is released by that relay.
    const dstChainKey =
      params.dstChainKey === hubChainKey || (direction === 'outbound' && params.dstChainKey === chainKey)
        ? undefined
        : params.dstChainKey;
    const mpcDst = dstChainKey !== undefined && isMpcRelayChainKeyType(dstChainKey) ? dstChainKey : undefined;

    try {
      const mpcRelay = this.getMpcRelayService(chainKey);
      if (mpcRelay) {
        // An outbound `tx` is a withdraw-auth's trackingId: no tx exists on the source chain.
        const outcome = (dstChainTxHash: string): TxHashPair | MpcWithdrawalSettlement =>
          direction === 'inbound' ? { srcChainTxHash: tx, dstChainTxHash } : { trackingId: tx, dstChainTxHash };
        let hubTx: string;
        if (direction === 'inbound') {
          const settled = await mpcRelay.waitForDeposit(tx, timeout);
          if (!settled.ok) return { ok: false, error: { phase: 'relay', cause: settled.error } };
          const hubMint = settled.value.txs?.hubMint?.hash;
          if (!hubMint) return missingFarSideHash(`deposit ${tx} settled without a hub mint tx`);
          hubTx = hubMint;
        } else {
          // Paying back to this chain, the relay releases it; otherwise the hub tx is the end of its leg.
          const paysBack = (params.dstChainKey ?? chainKey) === chainKey;
          const settled = await mpcRelay.waitForWithdrawal(tx, timeout, paysBack ? 'released' : 'burned');
          if (!settled.ok) return { ok: false, error: { phase: 'relay', cause: settled.error } };
          if (paysBack) {
            const release = settled.value.txs?.release?.hash;
            if (!release) return missingFarSideHash(`withdrawal ${tx} settled without a release tx`);
            return { ok: true, value: outcome(release) };
          }
          const burn = settled.value.txs?.burn?.hash;
          if (!burn) return missingFarSideHash(`withdrawal ${tx} settled without a hub tx`);
          hubTx = burn;
        }
        if (!dstChainKey) return { ok: true, value: outcome(hubTx) };
        // The MPC relay produced this hub tx, so no relay knows of its outbound message yet.
        const out = await this.settleDestinationLeg(hubTx, dstChainKey, timeout);
        return out.ok ? { ok: true, value: outcome(out.value) } : out;
      }

      if (mpcDst && chainKey === hubChainKey) return await this.settleHubRelease(tx, mpcDst, timeout);

      const verify = await this.verifyTxHash({ txHash: tx, chainKey });
      if (!verify.ok) return { ok: false, error: { phase: 'verification', cause: verify.error } };

      const packet = await relayTxAndWaitPacket({
        srcTxHash: tx,
        data: relayData,
        chainKey,
        relayerApiEndpoint: this.config.relay.relayerApiEndpoint,
        timeout,
      });
      if (!packet.ok) return { ok: false, error: { phase: 'relay', cause: packet.error } };

      // The intent relay carries its own hub delivery on to an intent-relay spoke, but not to an MPC chain.
      if (mpcDst) {
        const released = await this.settleHubRelease(packet.value.dst_tx_hash, mpcDst, timeout);
        if (!released.ok) return released;
        return { ok: true, value: { srcChainTxHash: tx, dstChainTxHash: released.value.dstChainTxHash } };
      }
      return { ok: true, value: { srcChainTxHash: tx, dstChainTxHash: packet.value.dst_tx_hash } };
    } catch (error) {
      return { ok: false, error: { phase: 'relay', cause: error } };
    }
  }

  /** Carry a hub tx no relay has seen out to `dstChainKey`; resolves to the payout tx on the destination. */
  private async settleDestinationLeg(
    hubTx: string,
    dstChainKey: SpokeChainKey,
    timeout: number | undefined,
  ): Promise<Result<string, SettlementFailure>> {
    if (isMpcRelayChainKeyType(dstChainKey)) {
      const released = await this.settleHubRelease(hubTx, dstChainKey, timeout);
      return released.ok ? { ok: true, value: released.value.dstChainTxHash } : released;
    }
    const packet = await relayTxAndWaitPacket({
      srcTxHash: hubTx,
      chainKey: this.hubProvider.chainConfig.chain.key,
      relayerApiEndpoint: this.config.relay.relayerApiEndpoint,
      timeout,
    });
    if (!packet.ok) return { ok: false, error: { phase: 'relay', cause: packet.error } };
    return { ok: true, value: packet.value.dst_tx_hash };
  }

  public async waitForTxReceipt<C extends Keys = Keys>(
    params: WaitForTxReceiptParams<C>,
  ): Promise<Result<WaitForTxReceiptReturnType<C>>> {
    try {
      const effectiveParams: WaitForTxReceiptParams<C> = {
        pollingIntervalMs: this.config.sodaxConfig.chains[params.chainKey].pollingConfig.pollingIntervalMs,
        maxTimeoutMs: this.config.sodaxConfig.chains[params.chainKey].pollingConfig.maxTimeoutMs,
        ...params,
      };

      return await this.chain(params.chainKey).operations.waitForTransactionReceipt(effectiveParams);
    } catch (error) {
      return { ok: false, error };
    }
  }
}

/** What `sodax.spoke` and the `spoke` of a feature are: the chains of `Keys`, through one interface. */
export type SpokeService<Keys extends SpokeChainKey = SpokeChainKey> = SpokeServiceInstance<Keys>;

type SpokeServiceConstructor = {
  /** Serves the hub alone, and is typed for it. */
  new (params: SpokeServiceConstructorParams): SpokeService<HubChainKey>;
  /** @internal Serves the hub and the chain types of `chains`. */
  new (params: SpokeServiceConstructorParams, chains: Partial<ChainEntries>): SpokeService;
  readonly prototype: SpokeService<HubChainKey>;
  encodeTransfer: typeof SpokeServiceInstance.encodeTransfer;
};

export const SpokeService: SpokeServiceConstructor = SpokeServiceInstance;
