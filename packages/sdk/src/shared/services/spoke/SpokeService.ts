import * as rlp from 'rlp';
import {
  decodeAbiParameters,
  encodeFunctionData,
  fromRlp,
  hexToBigInt,
  isHex,
  pad,
  toEventSelector,
  toHex,
  type Address,
  type PublicClient,
  type TransactionReceipt,
} from 'viem';
import {
  ChainKeys,
  type Hex,
  type BitcoinChainKey,
  type HubChainKey,
  type IconChainKey,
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
  type BitcoinMpcChainKey,
  getChainType,
  type EvmSpokeOnlyChainKey,
  ChainTypeArr,
  type GetEstimateGasReturnType,
  type EvmChainKey,
  getIntentRelayChainId,
  getMpcRelayChainInfo,
  MpcRelayChainMap,
  type MpcRelayChainKey,
  type TxReturnType,
  type DepositReturnType,
  type SendMessageReturnType,
  type TronDepositReturnType,
  type TronSendMessageReturnType,
  type XrpDepositReturnType,
  type XrpSendMessageReturnType,
  isBitcoinChainKey,
  type Result,
} from '@sodax/types';
import type { WalletBalanceMap } from './balance-utils.js';
import { assetManagerAbi } from '../../abis/index.js';
import { encodeAddress, encodeTokenIdentifier, reverseEncodeAddress } from '../../utils/shared-utils.js';
import { getEvmViemChain } from '../../utils/constant-utils.js';
import { StacksSpokeService } from './StacksSpokeService.js';
import { BitcoinSpokeService } from './BitcoinSpokeService.js';
import { NearSpokeService } from './NearSpokeService.js';
import { SonicSpokeService } from './SonicSpokeService.js';
import { SuiSpokeService } from './SuiSpokeService.js';
import { StellarSpokeService } from './StellarSpokeService.js';
import { SolanaSpokeService } from './SolanaSpokeService.js';
import { IconSpokeService } from './IconSpokeService.js';
import { EvmSpokeService } from './EvmSpokeService.js';
import { InjectiveSpokeService } from './InjectiveSpokeService.js';
import { TronSpokeService } from './TronSpokeService.js';
import { XrpSpokeService, type XrpDestinationReadiness } from './XrpSpokeService.js';
import { HederaSpokeService, type HederaDestinationReadiness } from './HederaSpokeService.js';
import { MonadSpokeService } from './MonadSpokeService.js';
import { TonSpokeService } from './TonSpokeService.js';
import { ZcashSpokeService } from './ZcashSpokeService.js';
import { CardanoSpokeService } from './CardanoSpokeService.js';
import { BitcoinMpcSpokeService } from './BitcoinMpcSpokeService.js';
import {
  isHubChainKeyType,
  isNearChainKeyType,
  isSolanaChainKeyType,
  isSpokeIsAllowanceValidParamsEvmSpoke,
  isSpokeIsAllowanceValidParamsHub,
  isSpokeIsAllowanceValidParamsStellar,
  isStellarChainKeyType,
  isSpokeApproveParamsHub,
  isSpokeApproveParamsEvmSpoke,
  isSpokeApproveParamsStellar,
  isStacksChainKeyType,
  isSuiChainKeyType,
  isMpcRelayChainKeyType,
  isMonadChainKeyType,
  isBitcoinChainKeyType,
  isEvmWalletProviderType,
  isUndefinedOrValidWalletProviderForChainKey,
  isXrpChainKeyType,
} from '../../guards.js';
import type { SodaxErrorContext, SodaxFeature } from '../../../errors/codes.js';
import { sodaxInvariant } from '../../../errors/invariant.js';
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
  SpokeApproveParamsHub,
  SpokeApproveParamsStellar,
  SpokeApproveParamsEvmSpoke,
  SettleParams,
  SettlementDirection,
  SettlementFailure,
} from '../../types/spoke-types.js';
import type { MpcWithdrawalSettlement, Settlement, TxHashPair } from '../../types/types.js';
import { relayTxAndWaitPacket, submitTransaction } from '../intentRelay/IntentRelayApiService.js';
import type {
  DepositRecord,
  HubRelease,
  MpcRelaySettlement,
  WithdrawalRecord,
} from '../mpcRelay/MpcRelayApiService.js';
import { Erc20Service, type Erc20ApprovalPlan, type Erc20ApproveParams } from '../erc-20/Erc20Service.js';
import { EvmAssetManagerService } from '../hub/EvmAssetManagerService.js';
import type { RequestTrustlineParams, StellarDestinationReadiness } from './StellarSpokeService.js';
import type { WalletMode } from './BitcoinSpokeService.js';
import { invariant } from '../../utils/tiny-invariant.js';

export type SpokeServiceType =
  | EvmSpokeService
  | SonicSpokeService
  | SolanaSpokeService
  | StellarSpokeService
  | IconSpokeService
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
  | CardanoSpokeService
  | BitcoinMpcSpokeService;

export type GetSpokeServiceType<C extends SpokeChainKey> = C extends EvmSpokeOnlyChainKey
  ? EvmSpokeService
  : C extends SonicChainKey
    ? SonicSpokeService
    : C extends SolanaChainKey
      ? SolanaSpokeService
      : C extends StellarChainKey
        ? StellarSpokeService
        : C extends IconChainKey
          ? IconSpokeService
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
                                : C extends BitcoinMpcChainKey
                                  ? BitcoinMpcSpokeService
                                  : SpokeServiceType;

export type SpokeServiceConstructorParams = {
  config: ConfigService;
  hubProvider: EvmHubProvider;
};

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

/** Why an XRPL release to `address` would be refused, worded for whoever picked the destination. */
function xrpRefusalMessage(
  reason: Extract<XrpDestinationReadiness, { ready: false }>['reason'],
  address: string,
  token: string,
): string {
  const refusals = {
    account_not_found: `XRPL destination ${address} does not exist — fund it with the XRP base reserve first (and add a trustline for an IOU)`,
    destination_tag_required: `XRPL destination ${address} requires a destination tag, which a release cannot carry — use an account without one`,
    deposit_auth: `XRPL destination ${address} has Deposit Authorization enabled and would refuse the release`,
    issuer_frozen: `XRPL token ${token} is globally frozen by its issuer, so a release of it cannot be paid`,
    issuer_transfer_fee: `XRPL token ${token} carries an issuer transfer fee, which a release cannot pay`,
    no_trustline: `XRPL destination ${address} has no trustline for ${token} — its owner must set one up (sodax.spoke.xrp.requestTrustline)`,
    trustline_unauthorized: `XRPL destination ${address} is not yet authorized by the issuer to hold ${token} — the issuer must authorize its trustline`,
    trustline_frozen: `XRPL destination ${address} trustline for ${token} is deep-frozen and cannot receive the release`,
    trustline_limit: `XRPL destination ${address} trustline limit for ${token} is too low for this amount — its owner must raise it (sodax.spoke.xrp.requestTrustline)`,
  } satisfies Record<typeof reason, string>;
  return refusals[reason];
}

/** Whether a release recipient can receive; a refusal names a `<chain>-<reason>` code and a message for whoever picked it. */
export type ReleaseRecipientReadiness = { ready: true } | { ready: false; reason: string; message: string };

const READY: ReleaseRecipientReadiness = { ready: true };
const refusal = (reason: string, message: string): ReleaseRecipientReadiness => ({ ready: false, reason, message });

/** Why a Stellar release to `address` would be refused, worded for whoever picked the destination. */
function stellarRefusalMessage(
  reason: Extract<StellarDestinationReadiness, { ready: false }>['reason'],
  address: string,
  token: string,
): string {
  const refusals = {
    account_not_found: `Stellar destination ${address} does not exist — fund it with the XLM base reserve first (and add a trustline for a non-XLM asset)`,
    no_trustline: `Stellar destination ${address} has no trustline for ${token} — its owner must set one up (sodax.spoke.stellar.requestTrustline)`,
    trustline_unauthorized: `Stellar destination ${address} is not authorized by the issuer to hold ${token} — the issuer must authorize its trustline`,
    trustline_limit: `Stellar destination ${address} trustline limit for ${token} is too low for this amount — its owner must raise it (sodax.spoke.stellar.requestTrustline)`,
  } satisfies Record<typeof reason, string>;
  return refusals[reason];
}

/** Why a NEAR release to `accountId` would be refused, worded for whoever picked the destination. */
function nearRefusalMessage(accountId: string, token: string): string {
  return `NEAR destination ${accountId} cannot hold ${token}: the account does not exist or has no storage registration for it — create the account if needed, then register storage (sodax.spoke.near.registerStorage)`;
}

/** Why a Hedera release to `address` would be refused, worded for whoever picked the destination. */
function hederaRefusalMessage(
  reason: Extract<HederaDestinationReadiness, { ready: false }>['reason'],
  address: string,
  token: string,
): string {
  const refusals = {
    account_missing: `Hedera destination ${address} has no Hedera account — create it (send it HBAR) and associate ${token} first`,
    not_associated: `Hedera destination ${address} is not associated with ${token} — its owner must associate it (sodax.spoke.hedera.requestAssociation)`,
    frozen: `Hedera destination ${address} is frozen for ${token} and cannot receive the release`,
    kyc_not_granted: `Hedera destination ${address} has no KYC grant for ${token} — the token's KYC authority must grant it`,
  } satisfies Record<typeof reason, string>;
  return refusals[reason];
}

export class SpokeService {
  private readonly hubProvider: EvmHubProvider;
  private readonly config: ConfigService;

  public readonly evm: EvmSpokeService; // EVM spoke chains only — use `sonic` for the hub
  public readonly sonic: SonicSpokeService;
  public readonly injective: InjectiveSpokeService;
  public readonly icon: IconSpokeService;
  public readonly sui: SuiSpokeService;
  public readonly solana: SolanaSpokeService;
  public readonly stellar: StellarSpokeService;
  public readonly bitcoin: BitcoinSpokeService;
  public readonly near: NearSpokeService;
  public readonly stacks: StacksSpokeService;
  public readonly tron: TronSpokeService;
  public readonly xrp: XrpSpokeService;
  /** Hedera HTS token associations; Hedera deposits and messages go through `evm`. */
  public readonly hedera: HederaSpokeService;
  public readonly monad: MonadSpokeService;
  public readonly ton: TonSpokeService;
  public readonly zcash: ZcashSpokeService;
  public readonly cardano: CardanoSpokeService;
  public readonly bitcoinMpc: BitcoinMpcSpokeService;

  public constructor({ config, hubProvider }: SpokeServiceConstructorParams) {
    this.config = config;
    this.hubProvider = hubProvider;
    this.evm = new EvmSpokeService(this.config);
    this.sonic = new SonicSpokeService(this.config);
    this.injective = new InjectiveSpokeService(this.config);
    this.icon = new IconSpokeService(this.config);
    this.sui = new SuiSpokeService(this.config);
    this.solana = new SolanaSpokeService(this.config);
    this.stellar = new StellarSpokeService(this.config);
    this.bitcoin = new BitcoinSpokeService(this.config);
    this.near = new NearSpokeService(this.config);
    this.stacks = new StacksSpokeService(this.config);
    this.tron = new TronSpokeService(this.config);
    this.xrp = new XrpSpokeService(this.config);
    this.hedera = new HederaSpokeService(this.config, this.evm);
    this.monad = new MonadSpokeService(this.config);
    this.ton = new TonSpokeService(this.config);
    this.zcash = new ZcashSpokeService(this.config);
    this.cardano = new CardanoSpokeService(this.config);
    this.bitcoinMpc = new BitcoinMpcSpokeService(this.config);
  }

  public getSpokeService<C extends SpokeChainKey>(chainKey: C): GetSpokeServiceType<C> {
    if (isHubChainKeyType(chainKey)) {
      // handle hub chain id first (since it is evm type, it is also included in evm chain id set)
      return this.sonic satisfies GetSpokeServiceType<SonicChainKey> as GetSpokeServiceType<C>;
    }

    const chainType = getChainType(chainKey);
    switch (chainType) {
      case 'EVM': {
        // Monad is EVM for wallets but settles through the MPC relay, not an EVM spoke's contracts.
        if (isMonadChainKeyType(chainKey)) {
          return this.monad satisfies GetSpokeServiceType<MonadChainKey> as GetSpokeServiceType<C>;
        }
        return this.evm satisfies GetSpokeServiceType<EvmSpokeOnlyChainKey> as GetSpokeServiceType<C>;
      }
      case 'INJECTIVE': {
        return this.injective satisfies GetSpokeServiceType<InjectiveChainKey> as GetSpokeServiceType<C>;
      }
      case 'ICON': {
        return this.icon satisfies GetSpokeServiceType<IconChainKey> as GetSpokeServiceType<C>;
      }
      case 'SUI': {
        return this.sui satisfies GetSpokeServiceType<SuiChainKey> as GetSpokeServiceType<C>;
      }
      case 'SOLANA': {
        return this.solana satisfies GetSpokeServiceType<SolanaChainKey> as GetSpokeServiceType<C>;
      }
      case 'STELLAR': {
        return this.stellar satisfies GetSpokeServiceType<StellarChainKey> as GetSpokeServiceType<C>;
      }
      case 'STACKS': {
        return this.stacks satisfies GetSpokeServiceType<StacksChainKey> as GetSpokeServiceType<C>;
      }
      case 'BITCOIN': {
        return this.bitcoin satisfies GetSpokeServiceType<BitcoinChainKey> as GetSpokeServiceType<C>;
      }
      case 'NEAR': {
        return this.near satisfies GetSpokeServiceType<NearChainKey> as GetSpokeServiceType<C>;
      }
      case 'TRON': {
        return this.tron satisfies GetSpokeServiceType<TronChainKey> as GetSpokeServiceType<C>;
      }
      case 'XRP': {
        return this.xrp satisfies GetSpokeServiceType<XrpChainKey> as GetSpokeServiceType<C>;
      }
      case 'TON': {
        return this.ton satisfies GetSpokeServiceType<TonChainKey> as GetSpokeServiceType<C>;
      }
      case 'ZCASH': {
        return this.zcash satisfies GetSpokeServiceType<ZcashChainKey> as GetSpokeServiceType<C>;
      }
      case 'CARDANO': {
        return this.cardano satisfies GetSpokeServiceType<CardanoChainKey> as GetSpokeServiceType<C>;
      }
      case 'BITCOIN_MPC': {
        return this.bitcoinMpc satisfies GetSpokeServiceType<BitcoinMpcChainKey> as GetSpokeServiceType<C>;
      }
      default: {
        const exhaustiveCheck: never = chainType; // The never type is used to ensure that the default case is exhaustive
        this.config.logger.debug('Unhandled exhaustive case', { value: exhaustiveCheck });
        throw new Error(`[getSpokeService] Invalid chain type. Valid chain types: ${ChainTypeArr.join(', ')}`);
      }
    }
  }

  /** Check ERC-20 allowance (EVM / hub) or Stellar trustline sufficiency. */
  public async isAllowanceValid(params: SpokeIsAllowanceValidParams): Promise<Result<boolean>> {
    try {
      if (isSpokeIsAllowanceValidParamsHub(params)) {
        const { srcChainKey, token, amount, owner, spender } = params;
        return await this.sonic.isAllowanceValid({
          token: token as Address,
          amount,
          owner: owner as Address,
          spender,
          chainKey: srcChainKey,
        });
      }

      if (isSpokeIsAllowanceValidParamsEvmSpoke(params)) {
        const { srcChainKey, token, amount, owner } = params;
        const spender = params.spender ?? this.config.getChainConfig(srcChainKey).addresses.assetManager;
        return await this.evm.isAllowanceValid({
          token: token as Address,
          amount,
          owner: owner as Address,
          spender,
          chainKey: srcChainKey,
        });
      }

      if (isSpokeIsAllowanceValidParamsStellar(params)) {
        const { token, amount, owner } = params;
        return {
          ok: true,
          value: await this.stellar.hasSufficientTrustline(token, amount, owner),
        };
      }

      return { ok: true, value: true };
    } catch (error) {
      return { ok: false, error };
    }
  }

  /**
   * Approve ERC-20 (hub / EVM spoke) or request a Stellar trustline. A TetherToken-lineage stale allowance is
   * zeroed first (two signatures, last hash returned); unsigned callers needing the full plan use {@link buildApproveTxs}.
   */
  public async approve<K extends SpokeChainKey, Raw extends boolean>(
    params: SpokeApproveParams<K, Raw>,
  ): Promise<Result<TxReturnType<K, Raw>>> {
    try {
      invariant(
        isUndefinedOrValidWalletProviderForChainKey(params.srcChainKey, params.walletProvider),
        `Invalid wallet provider for chain key: ${params.srcChainKey}, walletProvider.chainType: ${params.walletProvider?.chainType}`,
      );

      // `HubChainKey` is a subset of `EvmChainKey`, so hub and EVM spoke share `EvmReturnType<Raw>`.
      if (isSpokeApproveParamsHub(params) || isSpokeApproveParamsEvmSpoke(params)) {
        if (params.raw) {
          // A two-step plan cannot be a single `tx`; `buildApproveTxs` returns the whole plan.
          const tx = await Erc20Service.approve<Raw>({
            ...params,
            token: params.token,
            amount: params.amount,
            from: params.owner,
            spender: params.spender,
          } as Erc20ApproveParams<Raw>);

          return { ok: true, value: tx satisfies TxReturnType<EvmChainKey, Raw> as TxReturnType<K, Raw> };
        }

        const result = await this.executeErc20ApprovalPlan<Raw>(params);
        if (!result.ok) {
          return result;
        }

        return {
          ok: true,
          value: result.value satisfies TxReturnType<EvmChainKey, Raw> as TxReturnType<K, Raw>,
        };
      }

      if (isSpokeApproveParamsStellar(params)) {
        const result = await this.requestTrustlineForApproval<Raw>(params);

        return {
          ok: true,
          value: result satisfies TxReturnType<StellarChainKey, Raw> as TxReturnType<K, Raw>,
        };
      }

      return {
        ok: false,
        error: new Error('[SpokeService.approve] Only hub (Sonic), EVM spokes, and Stellar are supported'),
      };
    } catch (error) {
      return { ok: false, error };
    }
  }

  /**
   * Unsigned approval txs. `resetTx` is present only when a stale allowance must be cleared, and must be
   * mined before `approveTx` is valid.
   */
  public async buildApproveTxs<K extends SpokeChainKey>(
    params: SpokeApproveParams<K, true>,
  ): Promise<Result<ApprovalTxs<K>>> {
    try {
      if (isSpokeApproveParamsHub(params) || isSpokeApproveParamsEvmSpoke(params)) {
        const plan = await this.planErc20Approval(params, 'buildApproveTxs');
        // Encoding only — the raw path of `Erc20Service.approve` does no I/O.
        const encode = (amount: bigint): Promise<TxReturnType<EvmChainKey, true>> =>
          Erc20Service.approve<true>({
            token: params.token,
            amount,
            from: params.owner,
            spender: params.spender,
            raw: true,
          });

        // Encoded in broadcast order so the code reads the way the caller must act.
        const resetTx =
          plan.resetAmount === undefined
            ? undefined
            : ((await encode(plan.resetAmount)) satisfies TxReturnType<EvmChainKey, true> as TxReturnType<K, true>);
        const approveTx = (await encode(plan.approveAmount)) satisfies TxReturnType<EvmChainKey, true> as TxReturnType<
          K,
          true
        >;

        return { ok: true, value: resetTx === undefined ? { approveTx } : { resetTx, approveTx } };
      }

      if (isSpokeApproveParamsStellar(params)) {
        // Forced: `requestTrustline` reads `raw` at runtime, so `raw: false` would otherwise broadcast.
        const tx = await this.requestTrustlineForApproval<true>({ ...params, raw: true });

        // A trustline is always a single transaction — there is no allowance to reset.
        return {
          ok: true,
          value: { approveTx: tx satisfies TxReturnType<StellarChainKey, true> as TxReturnType<K, true> },
        };
      }

      return {
        ok: false,
        error: new Error('[SpokeService.buildApproveTxs] Only hub (Sonic), EVM spokes, and Stellar are supported'),
      };
    } catch (error) {
      return { ok: false, error };
    }
  }

  /**
   * Sign and broadcast the ERC-20 approval plan; a TetherToken-style `approve(0)` reset must be mined before
   * the approve is valid (an EIP-5792 atomic batch can carry both). Returns the last hash.
   */
  private async executeErc20ApprovalPlan<Raw extends boolean>(
    params: SpokeApproveParamsHub<HubChainKey, Raw> | SpokeApproveParamsEvmSpoke<EvmSpokeOnlyChainKey, Raw>,
  ): Promise<Result<TxReturnType<EvmChainKey, Raw>>> {
    const { walletProvider } = params;
    invariant(
      walletProvider !== undefined && isEvmWalletProviderType(walletProvider),
      '[SpokeService.approve] Expected an EVM wallet provider for a signed approval',
    );

    const plan = await this.planErc20Approval(params, 'approve');
    const sendApprove = (amount: bigint): Promise<Hex> =>
      Erc20Service.approve<false>({
        token: params.token,
        amount,
        from: params.owner,
        spender: params.spender,
        raw: false,
        walletProvider,
        // Covers the reset leg too — an approval must not broadcast on the wrong EVM network.
        expectedChainId: getEvmViemChain(params.srcChainKey).id,
      });

    if (plan.resetAmount !== undefined) {
      const resetHash = await sendApprove(plan.resetAmount);
      const receipt = await this.waitForTxReceipt({ txHash: resetHash, chainKey: params.srcChainKey });

      // The approve is certain to revert until the reset is on-chain, so stop rather than pay for it.
      if (!receipt.ok || receipt.value.status !== 'success') {
        return {
          ok: false,
          error: new Error(
            `[SpokeService.approve] allowance reset transaction ${resetHash} did not confirm. Retry the approval — once the reset has landed it takes a single transaction.`,
          ),
        };
      }
    }

    const txHash = await sendApprove(plan.approveAmount);

    return { ok: true, value: txHash satisfies TxReturnType<EvmChainKey, false> as TxReturnType<EvmChainKey, Raw> };
  }

  /** Stellar approves via a single trustline tx; shared by both approval entry points. */
  private requestTrustlineForApproval<Raw extends boolean>(
    params: SpokeApproveParamsStellar<StellarChainKey, Raw>,
  ): Promise<TxReturnType<StellarChainKey, Raw>> {
    return this.stellar.requestTrustline<Raw>({
      ...params,
      srcAddress: params.owner,
      srcChainKey: params.srcChainKey,
      token: params.token,
      amount: params.amount,
    } as RequestTrustlineParams<StellarChainKey, Raw>);
  }

  /** Resolve the chain-specific inputs {@link Erc20Service.planApproval} needs, and record the plan. */
  private async planErc20Approval<Raw extends boolean>(
    params: SpokeApproveParamsHub<HubChainKey, Raw> | SpokeApproveParamsEvmSpoke<EvmSpokeOnlyChainKey, Raw>,
    caller: 'approve' | 'buildApproveTxs',
  ): Promise<Erc20ApprovalPlan> {
    const plan = await Erc20Service.planApproval({
      token: params.token,
      owner: params.owner,
      spender: params.spender,
      amount: params.amount,
      nativeToken: this.config.getChainConfig(params.srcChainKey).nativeToken as Address,
      publicClient: this.getEvmPublicClient(params.srcChainKey),
    });

    this.logApprovalPlan(caller, params.srcChainKey, params.token, plan);
    return plan;
  }

  private getEvmPublicClient(chainKey: HubChainKey | EvmSpokeOnlyChainKey): PublicClient {
    return isHubChainKeyType(chainKey) ? this.sonic.publicClient : this.evm.getPublicClient(chainKey);
  }

  /** Log only plans with an extra tx to sign or an inconclusive probe; the ordinary single approve stays silent. */
  private logApprovalPlan(
    caller: 'approve' | 'buildApproveTxs',
    chainKey: SpokeChainKey,
    token: string,
    plan: Erc20ApprovalPlan,
  ): void {
    const isNoteworthy =
      plan.resetAmount !== undefined || plan.reason === 'reset-not-viable' || plan.reason === 'allowance-read-failed';
    if (!isNoteworthy) {
      return;
    }

    this.config.logger.debug(`[SpokeService.${caller}] approval plan`, {
      chainKey,
      token,
      needsReset: plan.resetAmount !== undefined,
      reason: plan.reason,
    });
  }

  public async estimateGas<C extends SpokeChainKey>(
    params: EstimateGasParams<C>,
  ): Promise<Result<GetEstimateGasReturnType<C>>> {
    try {
      if (isHubChainKeyType(params.chainKey)) {
        const value = (await this.hubProvider.service.estimateGas(
          params as EstimateGasParams<HubChainKey>,
        )) satisfies GetEstimateGasReturnType<HubChainKey> as GetEstimateGasReturnType<C>;
        return { ok: true, value };
      }

      const chainType = getChainType(params.chainKey);

      switch (chainType) {
        case 'EVM': {
          if (isMonadChainKeyType(params.chainKey)) {
            const value = (await this.monad.estimateGas(
              params as EstimateGasParams<MonadChainKey>,
            )) satisfies GetEstimateGasReturnType<EvmChainKey> as GetEstimateGasReturnType<C>;
            return { ok: true, value };
          }
          const value = (await this.evm.estimateGas(
            params as EstimateGasParams<EvmSpokeOnlyChainKey>,
          )) satisfies GetEstimateGasReturnType<EvmChainKey> as GetEstimateGasReturnType<C>;
          return { ok: true, value };
        }
        case 'INJECTIVE': {
          const value = (await this.injective.estimateGas(
            params as EstimateGasParams<InjectiveChainKey>,
          )) satisfies GetEstimateGasReturnType<InjectiveChainKey> as GetEstimateGasReturnType<C>;
          return { ok: true, value };
        }
        case 'ICON': {
          const value = (await this.icon.estimateGas(
            params as EstimateGasParams<IconChainKey>,
          )) satisfies GetEstimateGasReturnType<IconChainKey> as GetEstimateGasReturnType<C>;
          return { ok: true, value };
        }
        case 'SUI': {
          const value = (await this.sui.estimateGas(
            params as EstimateGasParams<SuiChainKey>,
          )) satisfies GetEstimateGasReturnType<SuiChainKey> as GetEstimateGasReturnType<C>;
          return { ok: true, value };
        }
        case 'SOLANA': {
          const value = (await this.solana.estimateGas(
            params as EstimateGasParams<SolanaChainKey>,
          )) satisfies GetEstimateGasReturnType<SolanaChainKey> as GetEstimateGasReturnType<C>;
          return { ok: true, value };
        }
        case 'STELLAR': {
          const value = (await this.stellar.estimateGas(
            params as EstimateGasParams<StellarChainKey>,
          )) satisfies GetEstimateGasReturnType<StellarChainKey> as GetEstimateGasReturnType<C>;
          return { ok: true, value };
        }
        case 'STACKS': {
          const value = (await this.stacks.estimateGas(
            params as EstimateGasParams<StacksChainKey>,
          )) satisfies GetEstimateGasReturnType<StacksChainKey> as GetEstimateGasReturnType<C>;
          return { ok: true, value };
        }
        case 'BITCOIN': {
          const value = (await this.bitcoin.estimateGas(
            params as EstimateGasParams<BitcoinChainKey>,
          )) satisfies GetEstimateGasReturnType<BitcoinChainKey> as GetEstimateGasReturnType<C>;
          return { ok: true, value };
        }
        case 'NEAR': {
          const value = (await this.near.estimateGas(
            params as EstimateGasParams<NearChainKey>,
          )) satisfies GetEstimateGasReturnType<NearChainKey> as GetEstimateGasReturnType<C>;
          return { ok: true, value };
        }
        case 'TRON': {
          const value = (await this.tron.estimateGas(
            params as EstimateGasParams<TronChainKey>,
          )) satisfies GetEstimateGasReturnType<TronChainKey> as GetEstimateGasReturnType<C>;
          return { ok: true, value };
        }
        case 'XRP': {
          const value = (await this.xrp.estimateGas(
            params as EstimateGasParams<XrpChainKey>,
          )) satisfies GetEstimateGasReturnType<XrpChainKey> as GetEstimateGasReturnType<C>;
          return { ok: true, value };
        }
        case 'TON': {
          const value = (await this.ton.estimateGas(
            params as EstimateGasParams<TonChainKey>,
          )) satisfies GetEstimateGasReturnType<TonChainKey> as GetEstimateGasReturnType<C>;
          return { ok: true, value };
        }
        case 'ZCASH': {
          const value = (await this.zcash.estimateGas(
            params as EstimateGasParams<ZcashChainKey>,
          )) satisfies GetEstimateGasReturnType<ZcashChainKey> as GetEstimateGasReturnType<C>;
          return { ok: true, value };
        }
        case 'CARDANO': {
          const value = (await this.cardano.estimateGas(
            params as EstimateGasParams<CardanoChainKey>,
          )) satisfies GetEstimateGasReturnType<CardanoChainKey> as GetEstimateGasReturnType<C>;
          return { ok: true, value };
        }
        case 'BITCOIN_MPC': {
          const value = (await this.bitcoinMpc.estimateGas(
            params as EstimateGasParams<BitcoinMpcChainKey>,
          )) satisfies GetEstimateGasReturnType<BitcoinMpcChainKey> as GetEstimateGasReturnType<C>;
          return { ok: true, value };
        }
        default: {
          const exhaustiveCheck: never = chainType;
          this.config.logger.debug('Unhandled exhaustive case', { value: exhaustiveCheck });
          return {
            ok: false,
            error: new Error(`[estimateGas] Invalid chain type. Valid chain types: ${ChainTypeArr.join(', ')}`),
          };
        }
      }
    } catch (error) {
      return { ok: false, error };
    }
  }

  /** RLP-encodes a transfer to match the Solidity `Transfer` struct. */
  public static encodeTransfer(token: Hex, from: Hex, to: Hex, amount: bigint, data: Hex): Hex {
    const rlpInput: rlp.Input = [
      token, // token (bytes)
      from, // from (bytes)
      to, // to (bytes)
      amount, // amount (uint256)
      data, // data (bytes)
    ];

    const rlpEncodedData = rlp.encode(rlpInput);

    return `0x${Buffer.from(rlpEncodedData).toString('hex')}`;
  }
  public async simulateDeposit(params: DepositParams<SpokeChainKey, boolean>): Promise<Result<boolean>> {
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

      const payload = SpokeService.encodeTransfer(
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
    switch (getChainType(srcChainKey)) {
      case 'ICON':
        return this.icon.encodeSimulationParams(token, assetManager);
      case 'SUI':
        return this.sui.encodeSimulationParams(token, assetManager);
      default:
        return {
          // Token identifiers on BITCOIN/NEAR/INJECTIVE are not addresses — recipient validation stays on the address leg only.
          encodedToken: encodeTokenIdentifier(srcChainKey, token),
          encodedSrcAddress: encodeAddress(srcChainKey, assetManager),
        };
    }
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

  public async deposit<K extends SpokeChainKey, R extends boolean>(
    params: DepositParams<K, R>,
  ): Promise<Result<DepositReturnType<K, R>>> {
    try {
      if (isHubChainKeyType(params.srcChainKey)) {
        const value = (await this.sonic.deposit(params as DepositParams<SonicChainKey, R>)) satisfies TxReturnType<
          SonicChainKey,
          R
        > as DepositReturnType<K, R>;
        return { ok: true, value };
      }

      const chainType = getChainType(params.srcChainKey);
      switch (chainType) {
        case 'EVM': {
          if (isMonadChainKeyType(params.srcChainKey)) {
            // Monad rides the MPC relay in address mode — no on-chain asset-manager simulation applies.
            const value = (await this.monad.deposit(params as DepositParams<MonadChainKey, R>)) satisfies TxReturnType<
              MonadChainKey,
              R
            > as DepositReturnType<K, R>;
            return { ok: true, value };
          }
          const verify = await this.verifyDepositSimulation(params);
          if (!verify.ok) return verify;
          const value = (await this.evm.deposit(
            params as DepositParams<EvmSpokeOnlyChainKey, R>,
          )) satisfies TxReturnType<EvmChainKey, R> as DepositReturnType<K, R>;
          return { ok: true, value };
        }
        case 'INJECTIVE': {
          const verify = await this.verifyDepositSimulation(params);
          if (!verify.ok) return verify;
          const value = (await this.injective.deposit(
            params as DepositParams<InjectiveChainKey, R>,
          )) satisfies TxReturnType<InjectiveChainKey, R> as DepositReturnType<K, R>;
          return { ok: true, value };
        }
        case 'STELLAR': {
          const verify = await this.verifyDepositSimulation(params);
          if (!verify.ok) return verify;
          const value = (await this.stellar.deposit(
            params as DepositParams<StellarChainKey, R>,
          )) satisfies TxReturnType<StellarChainKey, R> as DepositReturnType<K, R>;
          return { ok: true, value };
        }
        case 'SUI': {
          const verify = await this.verifyDepositSimulation(params);
          if (!verify.ok) return verify;
          const value = (await this.sui.deposit(params as DepositParams<SuiChainKey, R>)) satisfies TxReturnType<
            SuiChainKey,
            R
          > as DepositReturnType<K, R>;
          return { ok: true, value };
        }
        case 'ICON': {
          const verify = await this.verifyDepositSimulation(params);
          if (!verify.ok) return verify;
          const value = (await this.icon.deposit(params as DepositParams<IconChainKey, R>)) satisfies TxReturnType<
            IconChainKey,
            R
          > as DepositReturnType<K, R>;
          return { ok: true, value };
        }
        case 'SOLANA': {
          const verify = await this.verifyDepositSimulation(params);
          if (!verify.ok) return verify;
          const value = (await this.solana.deposit(params as DepositParams<SolanaChainKey, R>)) satisfies TxReturnType<
            SolanaChainKey,
            R
          > as DepositReturnType<K, R>;
          return { ok: true, value };
        }
        case 'STACKS': {
          const verify = await this.verifyDepositSimulation(params);
          if (!verify.ok) return verify;
          const value = (await this.stacks.deposit(params as DepositParams<StacksChainKey, R>)) satisfies TxReturnType<
            StacksChainKey,
            R
          > as DepositReturnType<K, R>;
          return { ok: true, value };
        }
        case 'BITCOIN': {
          const verify = await this.verifyDepositSimulation(params);
          if (!verify.ok) return verify;
          const value = (await this.bitcoin.deposit(
            params as DepositParams<BitcoinChainKey, R>,
          )) satisfies TxReturnType<BitcoinChainKey, R> as DepositReturnType<K, R>;
          return { ok: true, value };
        }
        case 'NEAR': {
          const verify = await this.verifyDepositSimulation(params);
          if (!verify.ok) return verify;
          const value = (await this.near.deposit(params as DepositParams<NearChainKey, R>)) satisfies TxReturnType<
            NearChainKey,
            R
          > as DepositReturnType<K, R>;
          return { ok: true, value };
        }
        case 'TRON': {
          // Tron rides the MPC relay in memo mode — no on-chain asset-manager simulation applies.
          const value = (await this.tron.deposit(
            params as DepositParams<TronChainKey, R>,
          )) satisfies TronDepositReturnType<R> as DepositReturnType<K, R>;
          return { ok: true, value };
        }
        case 'XRP': {
          // XRPL rides the MPC relay in memo mode — no on-chain asset-manager simulation applies.
          const value = (await this.xrp.deposit(
            params as DepositParams<XrpChainKey, R>,
          )) satisfies XrpDepositReturnType<R> as DepositReturnType<K, R>;
          return { ok: true, value };
        }
        case 'TON': {
          // TON rides the MPC relay in memo mode — no on-chain asset-manager simulation applies.
          const value = (await this.ton.deposit(params as DepositParams<TonChainKey, R>)) satisfies TxReturnType<
            TonChainKey,
            R
          > as DepositReturnType<K, R>;
          return { ok: true, value };
        }
        case 'ZCASH': {
          // Zcash rides the MPC relay in address mode — no on-chain asset-manager simulation applies.
          const value = (await this.zcash.deposit(params as DepositParams<ZcashChainKey, R>)) satisfies TxReturnType<
            ZcashChainKey,
            R
          > as DepositReturnType<K, R>;
          return { ok: true, value };
        }
        case 'CARDANO': {
          // Cardano rides the MPC relay in memo mode — no on-chain asset-manager simulation applies.
          const value = (await this.cardano.deposit(
            params as DepositParams<CardanoChainKey, R>,
          )) satisfies TxReturnType<CardanoChainKey, R> as DepositReturnType<K, R>;
          return { ok: true, value };
        }
        case 'BITCOIN_MPC': {
          const verify = await this.verifyDepositSimulation(params);
          if (!verify.ok) return verify;
          const value = (await this.bitcoinMpc.deposit(
            params as DepositParams<BitcoinMpcChainKey, R>,
          )) satisfies TxReturnType<BitcoinMpcChainKey, R> as DepositReturnType<K, R>;
          return { ok: true, value };
        }
        default: {
          const exhaustiveCheck: never = chainType;
          this.config.logger.debug('Unhandled exhaustive case', { value: exhaustiveCheck });
          return {
            ok: false,
            error: new Error(`[deposit] Invalid chain type. Valid chain types: ${ChainTypeArr.join(', ')}`),
          };
        }
      }
    } catch (error) {
      return { ok: false, error };
    }
  }

  public async verifyDepositSimulation<C extends SpokeChainKey, R extends boolean>(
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
  public async getDeposit<C extends SpokeChainKey>(params: GetDepositParams<C>): Promise<Result<bigint>> {
    try {
      if (isHubChainKeyType(params.srcChainKey)) {
        const value = await this.sonic.getDeposit(params as GetDepositParams<SonicChainKey>);
        return { ok: true, value };
      }

      const chainType = getChainType(params.srcChainKey);
      switch (chainType) {
        case 'EVM': {
          if (isMonadChainKeyType(params.srcChainKey)) {
            const value = await this.monad.getDeposit(params as GetDepositParams<MonadChainKey>);
            return { ok: true, value };
          }
          const value = await this.evm.getDeposit(params as GetDepositParams<EvmSpokeOnlyChainKey>);
          return { ok: true, value };
        }
        case 'INJECTIVE': {
          const value = await this.injective.getDeposit(params as GetDepositParams<InjectiveChainKey>);
          return { ok: true, value };
        }
        case 'STELLAR': {
          const value = await this.stellar.getDeposit(params as GetDepositParams<StellarChainKey>);
          return { ok: true, value };
        }
        case 'SUI': {
          const value = await this.sui.getDeposit(params as GetDepositParams<SuiChainKey>);
          return { ok: true, value };
        }
        case 'ICON': {
          const value = await this.icon.getDeposit(params as GetDepositParams<IconChainKey>);
          return { ok: true, value };
        }
        case 'SOLANA': {
          const value = await this.solana.getDeposit(params as GetDepositParams<SolanaChainKey>);
          return { ok: true, value };
        }
        case 'STACKS': {
          const value = await this.stacks.getDeposit(params as GetDepositParams<StacksChainKey>);
          return { ok: true, value };
        }
        case 'BITCOIN': {
          const value = await this.bitcoin.getDeposit(params as GetDepositParams<BitcoinChainKey>);
          return { ok: true, value };
        }
        case 'NEAR': {
          const value = await this.near.getDeposit(params as GetDepositParams<NearChainKey>);
          return { ok: true, value };
        }
        case 'TRON': {
          const value = await this.tron.getDeposit(params as GetDepositParams<TronChainKey>);
          return { ok: true, value };
        }
        case 'XRP': {
          const value = await this.xrp.getDeposit(params as GetDepositParams<XrpChainKey>);
          return { ok: true, value };
        }
        case 'TON': {
          const value = await this.ton.getDeposit(params as GetDepositParams<TonChainKey>);
          return { ok: true, value };
        }
        case 'ZCASH': {
          const value = await this.zcash.getDeposit(params as GetDepositParams<ZcashChainKey>);
          return { ok: true, value };
        }
        case 'CARDANO': {
          const value = await this.cardano.getDeposit(params as GetDepositParams<CardanoChainKey>);
          return { ok: true, value };
        }
        case 'BITCOIN_MPC': {
          const value = await this.bitcoinMpc.getDeposit(params as GetDepositParams<BitcoinMpcChainKey>);
          return { ok: true, value };
        }
        default: {
          const exhaustiveCheck: never = chainType;
          this.config.logger.debug('Unhandled exhaustive case', { value: exhaustiveCheck });
          return {
            ok: false,
            error: new Error(`[getDeposit] Invalid chain type. Valid chain types: ${ChainTypeArr.join(', ')}`),
          };
        }
      }
    } catch (error) {
      return { ok: false, error };
    }
  }

  /** `srcAddress`'s own wallet balance of a token in smallest units (unlike {@link getDeposit}, not the asset manager). */
  public async getWalletBalance<C extends SpokeChainKey>(params: GetBalanceParams<C>): Promise<Result<bigint>> {
    try {
      if (isHubChainKeyType(params.srcChainKey)) {
        const value = await this.sonic.getWalletBalance(params as GetBalanceParams<SonicChainKey>);
        return { ok: true, value };
      }

      const chainType = getChainType(params.srcChainKey);
      switch (chainType) {
        case 'EVM': {
          if (isMonadChainKeyType(params.srcChainKey)) {
            const value = await this.monad.getWalletBalance(params as GetBalanceParams<MonadChainKey>);
            return { ok: true, value };
          }
          const value = await this.evm.getWalletBalance(params as GetBalanceParams<EvmSpokeOnlyChainKey>);
          return { ok: true, value };
        }
        case 'INJECTIVE': {
          const value = await this.injective.getWalletBalance(params as GetBalanceParams<InjectiveChainKey>);
          return { ok: true, value };
        }
        case 'STELLAR': {
          const value = await this.stellar.getWalletBalance(params as GetBalanceParams<StellarChainKey>);
          return { ok: true, value };
        }
        case 'SUI': {
          const value = await this.sui.getWalletBalance(params as GetBalanceParams<SuiChainKey>);
          return { ok: true, value };
        }
        case 'ICON': {
          const value = await this.icon.getWalletBalance(params as GetBalanceParams<IconChainKey>);
          return { ok: true, value };
        }
        case 'SOLANA': {
          const value = await this.solana.getWalletBalance(params as GetBalanceParams<SolanaChainKey>);
          return { ok: true, value };
        }
        case 'STACKS': {
          const value = await this.stacks.getWalletBalance(params as GetBalanceParams<StacksChainKey>);
          return { ok: true, value };
        }
        case 'BITCOIN': {
          const value = await this.bitcoin.getWalletBalance(params as GetBalanceParams<BitcoinChainKey>);
          return { ok: true, value };
        }
        case 'NEAR': {
          const value = await this.near.getWalletBalance(params as GetBalanceParams<NearChainKey>);
          return { ok: true, value };
        }
        case 'TRON': {
          const value = await this.tron.getWalletBalance(params as GetBalanceParams<TronChainKey>);
          return { ok: true, value };
        }
        case 'XRP': {
          const value = await this.xrp.getWalletBalance(params as GetBalanceParams<XrpChainKey>);
          return { ok: true, value };
        }
        case 'TON': {
          const value = await this.ton.getWalletBalance(params as GetBalanceParams<TonChainKey>);
          return { ok: true, value };
        }
        case 'ZCASH': {
          const value = await this.zcash.getWalletBalance(params as GetBalanceParams<ZcashChainKey>);
          return { ok: true, value };
        }
        case 'CARDANO': {
          const value = await this.cardano.getWalletBalance(params as GetBalanceParams<CardanoChainKey>);
          return { ok: true, value };
        }
        case 'BITCOIN_MPC': {
          const value = await this.bitcoinMpc.getWalletBalance(params as GetBalanceParams<BitcoinMpcChainKey>);
          return { ok: true, value };
        }
        default: {
          const exhaustiveCheck: never = chainType;
          this.config.logger.debug('Unhandled exhaustive case', { value: exhaustiveCheck });
          return {
            ok: false,
            error: new Error(`[getWalletBalance] Invalid chain type. Valid chain types: ${ChainTypeArr.join(', ')}`),
          };
        }
      }
    } catch (error) {
      return { ok: false, error };
    }
  }

  /**
   * Multi-token {@link getWalletBalance}. An unreadable token is logged and reported as `0n`; fails only when the
   * whole batch is unusable (invalid chain, a shared round-trip failed, or no token could be read).
   */
  public async getWalletBalances<C extends SpokeChainKey>(
    params: GetBalancesParams<C>,
  ): Promise<Result<WalletBalanceMap>> {
    try {
      if (isHubChainKeyType(params.srcChainKey)) {
        const value = await this.sonic.getWalletBalances(params as GetBalancesParams<SonicChainKey>);
        return { ok: true, value };
      }

      const chainType = getChainType(params.srcChainKey);
      switch (chainType) {
        case 'EVM': {
          if (isMonadChainKeyType(params.srcChainKey)) {
            const value = await this.monad.getWalletBalances(params as GetBalancesParams<MonadChainKey>);
            return { ok: true, value };
          }
          const value = await this.evm.getWalletBalances(params as GetBalancesParams<EvmSpokeOnlyChainKey>);
          return { ok: true, value };
        }
        case 'INJECTIVE': {
          const value = await this.injective.getWalletBalances(params as GetBalancesParams<InjectiveChainKey>);
          return { ok: true, value };
        }
        case 'STELLAR': {
          const value = await this.stellar.getWalletBalances(params as GetBalancesParams<StellarChainKey>);
          return { ok: true, value };
        }
        case 'SUI': {
          const value = await this.sui.getWalletBalances(params as GetBalancesParams<SuiChainKey>);
          return { ok: true, value };
        }
        case 'ICON': {
          const value = await this.icon.getWalletBalances(params as GetBalancesParams<IconChainKey>);
          return { ok: true, value };
        }
        case 'SOLANA': {
          const value = await this.solana.getWalletBalances(params as GetBalancesParams<SolanaChainKey>);
          return { ok: true, value };
        }
        case 'STACKS': {
          const value = await this.stacks.getWalletBalances(params as GetBalancesParams<StacksChainKey>);
          return { ok: true, value };
        }
        case 'BITCOIN': {
          const value = await this.bitcoin.getWalletBalances(params as GetBalancesParams<BitcoinChainKey>);
          return { ok: true, value };
        }
        case 'NEAR': {
          const value = await this.near.getWalletBalances(params as GetBalancesParams<NearChainKey>);
          return { ok: true, value };
        }
        case 'TRON': {
          const value = await this.tron.getWalletBalances(params as GetBalancesParams<TronChainKey>);
          return { ok: true, value };
        }
        case 'XRP': {
          const value = await this.xrp.getWalletBalances(params as GetBalancesParams<XrpChainKey>);
          return { ok: true, value };
        }
        case 'TON': {
          const value = await this.ton.getWalletBalances(params as GetBalancesParams<TonChainKey>);
          return { ok: true, value };
        }
        case 'ZCASH': {
          const value = await this.zcash.getWalletBalances(params as GetBalancesParams<ZcashChainKey>);
          return { ok: true, value };
        }
        case 'CARDANO': {
          const value = await this.cardano.getWalletBalances(params as GetBalancesParams<CardanoChainKey>);
          return { ok: true, value };
        }
        case 'BITCOIN_MPC': {
          const value = await this.bitcoinMpc.getWalletBalances(params as GetBalancesParams<BitcoinMpcChainKey>);
          return { ok: true, value };
        }
        default: {
          const exhaustiveCheck: never = chainType;
          this.config.logger.debug('Unhandled exhaustive case', { value: exhaustiveCheck });
          return {
            ok: false,
            error: new Error(`[getWalletBalances] Invalid chain type. Valid chain types: ${ChainTypeArr.join(', ')}`),
          };
        }
      }
    } catch (error) {
      return { ok: false, error };
    }
  }

  /** Sends a message via the spoke connection contract to the user's hub wallet, which executes its payload. */
  public async sendMessage<K extends SpokeChainKey, Raw extends boolean>(
    params: SendMessageParams<K, Raw>,
  ): Promise<Result<SendMessageReturnType<K, Raw>>> {
    try {
      if (isHubChainKeyType(params.srcChainKey)) {
        const value = (await this.sonic.sendMessage(
          params as SendMessageParams<SonicChainKey, Raw>,
        )) as SendMessageReturnType<K, Raw>;
        return { ok: true, value };
      }

      const effectiveAddress = isBitcoinChainKey(params.srcChainKey)
        ? await this.bitcoin.getEffectiveWalletAddress(params.srcAddress)
        : params.srcAddress;
      const srcAddress = encodeAddress(params.srcChainKey, effectiveAddress);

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

      const chainType = getChainType(params.srcChainKey);
      switch (chainType) {
        case 'EVM': {
          if (isMonadChainKeyType(params.srcChainKey)) {
            const value = (await this.monad.sendMessage(
              params as SendMessageParams<MonadChainKey, Raw>,
            )) as TxReturnType<MonadChainKey, Raw> as SendMessageReturnType<K, Raw>;
            return { ok: true, value };
          }
          const verify = await this.verifySimulation(params);
          if (!verify.ok) return verify;
          const value = (await this.evm.sendMessage(
            params as SendMessageParams<EvmSpokeOnlyChainKey, Raw>,
          )) as TxReturnType<EvmSpokeOnlyChainKey, Raw> as SendMessageReturnType<K, Raw>;
          return { ok: true, value };
        }
        case 'INJECTIVE': {
          const verify = await this.verifySimulation(params);
          if (!verify.ok) return verify;
          const value = (await this.injective.sendMessage(
            params as SendMessageParams<InjectiveChainKey, Raw>,
          )) as TxReturnType<InjectiveChainKey, Raw> as SendMessageReturnType<K, Raw>;
          return { ok: true, value };
        }
        case 'ICON': {
          const verify = await this.verifySimulation(params);
          if (!verify.ok) return verify;
          const value = (await this.icon.sendMessage(params as SendMessageParams<IconChainKey, Raw>)) as TxReturnType<
            IconChainKey,
            Raw
          > as SendMessageReturnType<K, Raw>;
          return { ok: true, value };
        }
        case 'SUI': {
          const verify = await this.verifySimulation(params);
          if (!verify.ok) return verify;
          const value = (await this.sui.sendMessage(params as SendMessageParams<SuiChainKey, Raw>)) as TxReturnType<
            SuiChainKey,
            Raw
          > as SendMessageReturnType<K, Raw>;
          return { ok: true, value };
        }
        case 'SOLANA': {
          const verify = await this.verifySimulation(params);
          if (!verify.ok) return verify;
          const value = (await this.solana.sendMessage(
            params as SendMessageParams<SolanaChainKey, Raw>,
          )) as TxReturnType<SolanaChainKey, Raw> as SendMessageReturnType<K, Raw>;
          return { ok: true, value };
        }
        case 'STELLAR': {
          const verify = await this.verifySimulation(params);
          if (!verify.ok) return verify;
          const value = (await this.stellar.sendMessage(
            params as SendMessageParams<StellarChainKey, Raw>,
          )) as TxReturnType<StellarChainKey, Raw> as SendMessageReturnType<K, Raw>;
          return { ok: true, value };
        }
        case 'STACKS': {
          const verify = await this.verifySimulation(params);
          if (!verify.ok) return verify;
          const value = (await this.stacks.sendMessage(
            params as SendMessageParams<StacksChainKey, Raw>,
          )) as TxReturnType<StacksChainKey, Raw> as SendMessageReturnType<K, Raw>;
          return { ok: true, value };
        }
        case 'BITCOIN': {
          const verify = await this.verifySimulation(params);
          if (!verify.ok) return verify;
          const value = (await this.bitcoin.sendMessage(
            params as SendMessageParams<BitcoinChainKey, Raw> & { walletMode?: WalletMode },
          )) as TxReturnType<BitcoinChainKey, Raw> as SendMessageReturnType<K, Raw>;
          return { ok: true, value };
        }
        case 'NEAR': {
          const verify = await this.verifySimulation(params);
          if (!verify.ok) return verify;
          const value = (await this.near.sendMessage(params as SendMessageParams<NearChainKey, Raw>)) as TxReturnType<
            NearChainKey,
            Raw
          > as SendMessageReturnType<K, Raw>;
          return { ok: true, value };
        }
        case 'TRON': {
          const value = (await this.tron.sendMessage(
            params as SendMessageParams<TronChainKey, Raw>,
          )) satisfies TronSendMessageReturnType<Raw> as SendMessageReturnType<K, Raw>;
          return { ok: true, value };
        }
        case 'XRP': {
          const value = (await this.xrp.sendMessage(
            params as SendMessageParams<XrpChainKey, Raw>,
          )) satisfies XrpSendMessageReturnType<Raw> as SendMessageReturnType<K, Raw>;
          return { ok: true, value };
        }
        case 'TON': {
          const value = (await this.ton.sendMessage(params as SendMessageParams<TonChainKey, Raw>)) as TxReturnType<
            TonChainKey,
            Raw
          > as SendMessageReturnType<K, Raw>;
          return { ok: true, value };
        }
        case 'ZCASH': {
          const value = (await this.zcash.sendMessage(params as SendMessageParams<ZcashChainKey, Raw>)) as TxReturnType<
            ZcashChainKey,
            Raw
          > as SendMessageReturnType<K, Raw>;
          return { ok: true, value };
        }
        case 'CARDANO': {
          const value = (await this.cardano.sendMessage(
            params as SendMessageParams<CardanoChainKey, Raw>,
          )) as TxReturnType<CardanoChainKey, Raw> as SendMessageReturnType<K, Raw>;
          return { ok: true, value };
        }
        case 'BITCOIN_MPC': {
          const value = (await this.bitcoinMpc.sendMessage(
            params as SendMessageParams<BitcoinMpcChainKey, Raw>,
          )) as TxReturnType<BitcoinMpcChainKey, Raw> as SendMessageReturnType<K, Raw>;
          return { ok: true, value };
        }
        default: {
          const exhaustiveCheck: never = chainType;
          this.config.logger.debug('Unhandled exhaustive case', { value: exhaustiveCheck });
          return {
            ok: false,
            error: new Error(`[sendMessage] Invalid chain type. Valid chain types: ${ChainTypeArr.join(', ')}`),
          };
        }
      }
    } catch (error) {
      return { ok: false, error };
    }
  }

  public async verifySimulation<K extends SpokeChainKey, Raw extends boolean>(
    params: VerifySimulationParams<K, Raw>,
  ): Promise<Result<void>> {
    try {
      if (!params.skipSimulation) {
        const effectiveAddr = isBitcoinChainKey(params.srcChainKey)
          ? await this.bitcoin.getEffectiveWalletAddress(params.srcAddress)
          : params.srcAddress;
        const srcAddress = encodeAddress(params.srcChainKey, effectiveAddr);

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
  public async getLimit(token: string, chainId: SpokeChainKey): Promise<Result<bigint>> {
    try {
      if (isNearChainKeyType(chainId)) {
        const value = await this.near.getLimit(token, chainId);
        return { ok: true, value };
      }
      return { ok: false, error: new Error(`getLimit not supported for ${chainId} chain`) };
    } catch (error) {
      return { ok: false, error };
    }
  }

  /** Currently available withdrawable amount for a token. */
  public async getAvailable(token: string, chainId: SpokeChainKey): Promise<Result<bigint>> {
    try {
      if (isNearChainKeyType(chainId)) {
        const value = await this.near.getAvailable(token, chainId);
        return { ok: true, value };
      }
      return { ok: false, error: new Error(`getAvailable not supported for ${chainId} chain`) };
    } catch (error) {
      return { ok: false, error };
    }
  }
  /** Verifies the tx exists on chain; only Stellar and Solana are checked, others are assumed to exist. */
  public async verifyTxHash(params: VerifyTxHashParams): Promise<Result<boolean>> {
    try {
      const { txHash, chainKey } = params;

      if (isSolanaChainKeyType(chainKey)) {
        const result = await this.solana.waitForTransactionReceipt({ txHash, chainKey });

        if (!result.ok || result.value.status !== 'success') {
          this.config.logger.warn(
            `Solana verifyTxHash failed: ${!result.ok ? result.error : 'error' in result.value ? result.value.error : 'unknown'}`,
          );
          this.config.logger.warn('Returning true to assume transaction exists on chain in future ');
          return { ok: true, value: true };
        }

        return { ok: true, value: true };
      }
      if (isNearChainKeyType(chainKey)) {
        return this.verifyReceiptStatus(this.near.waitForTransactionReceipt({ txHash, chainKey }));
      }
      if (isStellarChainKeyType(chainKey)) {
        return this.verifyReceiptStatus(this.stellar.waitForTransactionReceipt({ txHash, chainKey }));
      }
      if (isSuiChainKeyType(chainKey)) {
        return this.verifyReceiptStatus(this.sui.waitForTransactionReceipt({ txHash, chainKey }));
      }
      if (isStacksChainKeyType(chainKey)) {
        return this.verifyReceiptStatus(this.stacks.waitForTransactionReceipt({ txHash, chainKey }));
      }

      return { ok: true, value: true };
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
   * Notify the MPC relay (which does not watch the hub) of the release a hub tx sends to `dstChainKey`.
   * Waits for the hub tx to confirm, never for the payout. When the tx sends several releases to that chain (a
   * solver bundling payouts into one fill), `recipient` and/or `amount` pick the one; without them it fails.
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
    const submitted = await this.getMpcRelaySettlement(release.dstChainKey).submitHubRelease(release);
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
      return await this.getMpcRelaySettlement(release.dstChainKey).getHubReleaseRecord(release);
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
      const released = await this.getMpcRelaySettlement(release.dstChainKey).waitForHubRelease(release, timeout);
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
   * Whether a release to `recipient` would be accepted (the release fails after the hub burned funds otherwise): an
   * XRPL or Stellar recipient needs a usable trustline, a Hedera HTS recipient an association, and a NEAR account
   * NEP-141 storage. `recipient` is hub-encoded; `amount`/`maxAmount` are in the spoke token's decimals. A refusal
   * carries a `<chain>-<reason>` code; a failed read throws.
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
    if (chainKey === ChainKeys.HEDERA_MAINNET) {
      const address = reverseEncodeAddress(chainKey, recipient);
      const readiness = await this.hedera.checkDestination({ address, token });
      return readiness.ready
        ? READY
        : refusal(`hedera-${readiness.reason}`, hederaRefusalMessage(readiness.reason, address, token));
    }
    if (isStellarChainKeyType(chainKey)) {
      const address = reverseEncodeAddress(chainKey, recipient);
      const readiness = await this.stellar.checkDestination({ address, token, amount: maxAmount ?? amount });
      return readiness.ready
        ? READY
        : refusal(`stellar-${readiness.reason}`, stellarRefusalMessage(readiness.reason, address, token));
    }
    if (isNearChainKeyType(chainKey)) {
      const accountId = reverseEncodeAddress(chainKey, recipient);
      return (await this.near.isStorageRegistered(token, accountId))
        ? READY
        : refusal('near-storage_unregistered', nearRefusalMessage(accountId, token));
    }
    if (isXrpChainKeyType(chainKey)) {
      const address = reverseEncodeAddress(chainKey, recipient);
      const readiness = await this.xrp.checkDestination({ address, token, amount, maxAmount });
      return readiness.ready
        ? READY
        : refusal(`xrpl-${readiness.reason}`, xrpRefusalMessage(readiness.reason, address, token));
    }
    return READY;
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
    switch (getChainType(chainKey)) {
      case 'TRON':
        return this.tron;
      case 'XRP':
        return this.xrp;
      case 'TON':
        return this.ton;
      case 'ZCASH':
        return this.zcash;
      case 'CARDANO':
        return this.cardano;
      case 'BITCOIN_MPC':
        return this.bitcoinMpc;
      case 'EVM':
        if (isMonadChainKeyType(chainKey)) return this.monad;
        throw new Error(`[SpokeService.settle] no MPC relay settlement service for chain ${chainKey}`);
      default:
        // Falling through to the intent relay would submit a packet nothing is waiting for.
        throw new Error(`[SpokeService] no MPC relay settlement service for chain ${chainKey}`);
    }
  }

  /** One read of an inbound MPC-relay deposit's record, or `undefined` when the chain rides the intent relay. */
  public async getMpcRelayDeposit(chainKey: SpokeChainKey, tx: string): Promise<Result<DepositRecord> | undefined> {
    return this.getMpcRelayService(chainKey)?.getDepositRecord(tx);
  }

  /** Notify the MPC relay of a broadcast deposit without waiting for it to land. */
  public async submitMpcDeposit({
    chainKey,
    txHash,
  }: {
    chainKey: MpcRelayChainKey;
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
    chainKey: MpcRelayChainKey;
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
  public async settle<K extends SpokeChainKey, D extends SettlementDirection>(
    params: SettleParams<K, D>,
  ): Promise<Result<Settlement<K, D>, SettlementFailure>> {
    // The outcome's shape follows chainKey and direction, which the union below cannot carry.
    return (await this.settleAny(params)) satisfies Result<
      TxHashPair | MpcWithdrawalSettlement,
      SettlementFailure
    > as Result<Settlement<K, D>, SettlementFailure>;
  }

  private async settleAny(
    params: SettleParams,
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

      // Bitcoin borrow/withdraw are on-demand: a signed payload, tracked under a derived `od:<hash>`.
      const identity =
        direction === 'outbound' && isBitcoinChainKeyType(chainKey)
          ? this.bitcoin.getOnDemandRelayIdentity(tx)
          : { srcTxHash: tx, data: relayData, pollTxHash: undefined };

      const packet = await relayTxAndWaitPacket({
        ...identity,
        chainKey,
        relayerApiEndpoint: this.config.relay.relayerApiEndpoint,
        timeout,
      });
      if (!packet.ok) return { ok: false, error: { phase: 'relay', cause: packet.error } };

      // On-demand relays track the derived poll id, not the opaque payload; others keep the spoke tx.
      const srcChainTxHash = identity.pollTxHash ?? tx;
      // The intent relay carries its own hub delivery on to an intent-relay spoke, but not to an MPC chain.
      if (mpcDst) {
        const released = await this.settleHubRelease(packet.value.dst_tx_hash, mpcDst, timeout);
        if (!released.ok) return released;
        return { ok: true, value: { srcChainTxHash, dstChainTxHash: released.value.dstChainTxHash } };
      }
      return { ok: true, value: { srcChainTxHash, dstChainTxHash: packet.value.dst_tx_hash } };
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

  private async verifyReceiptStatus(receiptPromise: Promise<Result<{ status: string }>>): Promise<Result<boolean>> {
    const result = await receiptPromise;
    return result.ok && result.value.status === 'success'
      ? { ok: true, value: true }
      : { ok: false, error: new Error('TRANSACTION_VERIFICATION_FAILED') };
  }

  public async waitForTxReceipt<C extends SpokeChainKey = SpokeChainKey>(
    params: WaitForTxReceiptParams<C>,
  ): Promise<Result<WaitForTxReceiptReturnType<C>>> {
    try {
      const effectiveParams: WaitForTxReceiptParams<C> = {
        pollingIntervalMs: this.config.sodaxConfig.chains[params.chainKey].pollingConfig.pollingIntervalMs,
        maxTimeoutMs: this.config.sodaxConfig.chains[params.chainKey].pollingConfig.maxTimeoutMs,
        ...params,
      };

      if (isHubChainKeyType(params.chainKey)) {
        return (await this.sonic.waitForTransactionReceipt(
          effectiveParams as WaitForTxReceiptParams<SonicChainKey>,
        )) satisfies Result<WaitForTxReceiptReturnType<SonicChainKey>> as Result<WaitForTxReceiptReturnType<C>>;
      }

      const chainType = getChainType(params.chainKey);
      switch (chainType) {
        case 'EVM': {
          if (isMonadChainKeyType(params.chainKey)) {
            return (await this.monad.waitForTransactionReceipt(
              effectiveParams as WaitForTxReceiptParams<MonadChainKey>,
            )) satisfies Result<WaitForTxReceiptReturnType<MonadChainKey>> as Result<WaitForTxReceiptReturnType<C>>;
          }
          return (await this.evm.waitForTransactionReceipt(
            effectiveParams as WaitForTxReceiptParams<EvmSpokeOnlyChainKey>,
          )) satisfies Result<WaitForTxReceiptReturnType<EvmSpokeOnlyChainKey>> as Result<
            WaitForTxReceiptReturnType<C>
          >;
        }
        case 'INJECTIVE': {
          return (await this.injective.waitForTransactionReceipt(
            effectiveParams as WaitForTxReceiptParams<InjectiveChainKey>,
          )) satisfies Result<WaitForTxReceiptReturnType<InjectiveChainKey>> as Result<WaitForTxReceiptReturnType<C>>;
        }
        case 'ICON': {
          return (await this.icon.waitForTransactionReceipt(
            effectiveParams as WaitForTxReceiptParams<IconChainKey>,
          )) satisfies Result<WaitForTxReceiptReturnType<IconChainKey>> as Result<WaitForTxReceiptReturnType<C>>;
        }
        case 'SUI': {
          return (await this.sui.waitForTransactionReceipt(
            effectiveParams as WaitForTxReceiptParams<SuiChainKey>,
          )) satisfies Result<WaitForTxReceiptReturnType<SuiChainKey>> as Result<WaitForTxReceiptReturnType<C>>;
        }
        case 'SOLANA': {
          return (await this.solana.waitForTransactionReceipt(
            effectiveParams as WaitForTxReceiptParams<SolanaChainKey>,
          )) satisfies Result<WaitForTxReceiptReturnType<SolanaChainKey>> as Result<WaitForTxReceiptReturnType<C>>;
        }
        case 'STELLAR': {
          return (await this.stellar.waitForTransactionReceipt(
            effectiveParams as WaitForTxReceiptParams<StellarChainKey>,
          )) satisfies Result<WaitForTxReceiptReturnType<StellarChainKey>> as Result<WaitForTxReceiptReturnType<C>>;
        }
        case 'STACKS': {
          return (await this.stacks.waitForTransactionReceipt(
            effectiveParams as WaitForTxReceiptParams<StacksChainKey>,
          )) satisfies Result<WaitForTxReceiptReturnType<StacksChainKey>> as Result<WaitForTxReceiptReturnType<C>>;
        }
        case 'BITCOIN': {
          return (await this.bitcoin.waitForTransactionReceipt(
            effectiveParams as WaitForTxReceiptParams<BitcoinChainKey>,
          )) satisfies Result<WaitForTxReceiptReturnType<BitcoinChainKey>> as Result<WaitForTxReceiptReturnType<C>>;
        }
        case 'NEAR': {
          return (await this.near.waitForTransactionReceipt(
            effectiveParams as WaitForTxReceiptParams<NearChainKey>,
          )) satisfies Result<WaitForTxReceiptReturnType<NearChainKey>> as Result<WaitForTxReceiptReturnType<C>>;
        }
        case 'TRON': {
          return (await this.tron.waitForTransactionReceipt(
            effectiveParams as WaitForTxReceiptParams<TronChainKey>,
          )) satisfies Result<WaitForTxReceiptReturnType<TronChainKey>> as Result<WaitForTxReceiptReturnType<C>>;
        }
        case 'XRP': {
          return (await this.xrp.waitForTransactionReceipt(
            effectiveParams as WaitForTxReceiptParams<XrpChainKey>,
          )) satisfies Result<WaitForTxReceiptReturnType<XrpChainKey>> as Result<WaitForTxReceiptReturnType<C>>;
        }
        case 'TON': {
          return (await this.ton.waitForTransactionReceipt(
            effectiveParams as WaitForTxReceiptParams<TonChainKey>,
          )) satisfies Result<WaitForTxReceiptReturnType<TonChainKey>> as Result<WaitForTxReceiptReturnType<C>>;
        }
        case 'ZCASH': {
          return (await this.zcash.waitForTransactionReceipt(
            effectiveParams as WaitForTxReceiptParams<ZcashChainKey>,
          )) satisfies Result<WaitForTxReceiptReturnType<ZcashChainKey>> as Result<WaitForTxReceiptReturnType<C>>;
        }
        case 'CARDANO': {
          return (await this.cardano.waitForTransactionReceipt(
            effectiveParams as WaitForTxReceiptParams<CardanoChainKey>,
          )) satisfies Result<WaitForTxReceiptReturnType<CardanoChainKey>> as Result<WaitForTxReceiptReturnType<C>>;
        }
        case 'BITCOIN_MPC': {
          return (await this.bitcoinMpc.waitForTransactionReceipt(
            effectiveParams as WaitForTxReceiptParams<BitcoinMpcChainKey>,
          )) satisfies Result<WaitForTxReceiptReturnType<BitcoinMpcChainKey>> as Result<WaitForTxReceiptReturnType<C>>;
        }
        default: {
          const exhaustiveCheck: never = chainType;
          this.config.logger.debug('Unhandled exhaustive case', { value: exhaustiveCheck });
          return { ok: false, error: new Error(`waitForTransactionReceipt not supported for ${params.chainKey}`) };
        }
      }
    } catch (error) {
      return { ok: false, error };
    }
  }
}
