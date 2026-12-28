import { mapRelayFailure } from '../../errors/relay-error-mapping.js';
import {
  verifyFailed,
  intentCreationFailed,
  executionFailed,
  approveFailed,
  allowanceCheckFailed,
} from '../../errors/wrappers.js';
import {
  type MigrateOrchestrationError,
  type MigrationAllowanceCheckError,
  type MigrationApproveError,
  type MigrationCreateIntentError,
  isMigrateOrchestrationError,
  isMigrationAllowanceCheckError,
  isMigrationApproveError,
  isMigrationCreateIntentError,
  migrationInvariant,
} from './errors.js';
import {
  BnUSDMigrationService,
  type UnifiedBnUSDMigrateParams,
  type UnifiedBnUSDMigrateAction,
} from './BnUSDMigrationService.js';
import { isUnifiedBnUSDMigrateParams } from './migration-guards.js';
import {
  type SpokeService,
  relayTxAndWaitPacket,
  encodeAddress,
  waitUntilIntentExecuted,
  type HubProvider,
  isHubChainKeyType,
  isUndefinedOrValidWalletProviderForChainKey,
} from '../../shared/index.js';
import { walletNameOf } from '../../shared/chain/signer.js';
import {
  ChainKeys,
  type Address,
  getIntentRelayChainId,
  type Hex,
  type HttpUrl,
  type Result,
  type TxReturnType,
  isLegacybnUSDToken,
  isLegacybnUSDChainId,
  isNewbnUSDChainId,
  type SpokeChainKey,
  isNewbnUSDToken,
  type GetAddressType,
  type GetTokenAddressType,
  type GetWalletProviderType,
  type HubChainKey,
  type DepositReturnType,
} from '@sodax/types';
import { isAddress } from 'viem';
import type { ConfigService } from '../../shared/config/ConfigService.js';
import type { IntentTxResult, TxHashPair } from '../../shared/types/types.js';

export type MigrationAction = 'migrate' | 'revert';

export type MigrationParams<K extends SpokeChainKey> = UnifiedBnUSDMigrateParams<K>;
export type MigrationRevertParams<K extends SpokeChainKey> = UnifiedBnUSDMigrateParams<K>;

export const SupportedMigrationTokens = ['bnUSD'] as const;
export type MigrationTokens = (typeof SupportedMigrationTokens)[number];

export type MigrationServiceConstructorParams<Keys extends SpokeChainKey = SpokeChainKey> = {
  hubProvider: HubProvider;
  config: ConfigService;
  spoke: SpokeService<Keys>;
};

/**
 * Facade over legacy ↔ new bnUSD migrations.
 * `migrate*` methods relay to the hub and wait; `createMigrate*Intent` only submit the spoke deposit.
 * @namespace SodaxFeatures
 */
export class MigrationService<in Keys extends SpokeChainKey = SpokeChainKey> {
  readonly bnUSDMigrationService: BnUSDMigrationService;
  readonly hubProvider: HubProvider;
  readonly relayerApiEndpoint: HttpUrl;
  readonly config: ConfigService;
  readonly spoke: SpokeService<Keys>;

  constructor({ hubProvider, config, spoke }: MigrationServiceConstructorParams<Keys>) {
    this.hubProvider = hubProvider;
    this.bnUSDMigrationService = new BnUSDMigrationService({ hubProvider, config });
    this.relayerApiEndpoint = config.relay.relayerApiEndpoint;
    this.config = config;
    this.spoke = spoke;
  }

  public async isAllowanceValid<K extends Keys>(
    params: MigrationParams<K> | MigrationRevertParams<K>,
    action: MigrationAction,
  ): Promise<Result<boolean, MigrationAllowanceCheckError>> {
    const baseCtx = { srcChainKey: params.srcChainKey };
    try {
      this.spoke.assertListed(params.srcChainKey, migrationInvariant, { ...baseCtx, field: 'srcChainKey' });
      migrationInvariant(action === 'migrate' || action === 'revert', 'Invalid action', {
        ...baseCtx,
        field: 'action',
      });
      migrationInvariant(params.amount > 0n, 'Amount must be greater than 0', { ...baseCtx, field: 'amount' });

      migrationInvariant(params.dstAddress.length > 0, 'To address is required', { ...baseCtx, field: 'dstAddress' });
      migrationInvariant(isUnifiedBnUSDMigrateParams(params), 'Invalid params', { ...baseCtx, field: 'params' });

      const { srcChainKey } = params;
      const { approval } = this.spoke.ask(srcChainKey);
      if (!approval) return { ok: true, value: true };
      if (action === 'migrate') {
        const bnUSD = this.config.getChainConfig(srcChainKey).supportedTokens.bnUSD?.address ?? '';
        migrationInvariant(approval.isToken(bnUSD), `bnUSD token not found for chain key: ${srcChainKey}`, {
          ...baseCtx,
          field: 'bnUSDTokenAddress',
        });
      }

      const inner = await approval.isGranted({
        chainKey: srcChainKey,
        token: params.srcbnUSD,
        amount: params.amount,
        owner: params.srcAddress,
        spender: isHubChainKeyType(srcChainKey)
          ? await this.hubSpenderOf(srcChainKey, params.srcAddress, action)
          : undefined,
      });

      if (inner.ok) return inner;
      return {
        ok: false,
        error: allowanceCheckFailed('migration', inner.error, baseCtx),
      };
    } catch (error) {
      if (isMigrationAllowanceCheckError(error)) return { ok: false, error };
      return {
        ok: false,
        error: allowanceCheckFailed('migration', error, baseCtx),
      };
    }
  }

  public async approve<K extends Keys, Raw extends boolean>(
    _params: UnifiedBnUSDMigrateAction<K, Raw>,
    action: MigrationAction,
  ): Promise<Result<TxReturnType<K, Raw>, MigrationApproveError>> {
    const { params } = _params;
    const baseCtx = { srcChainKey: params.srcChainKey };

    const wrapApproveFailure = (cause: unknown) => approveFailed('migration', cause, baseCtx);

    try {
      this.spoke.assertListed(params.srcChainKey, migrationInvariant, { ...baseCtx, field: 'srcChainKey' });
      migrationInvariant(action === 'migrate' || action === 'revert', 'Invalid action', {
        ...baseCtx,
        field: 'action',
      });
      migrationInvariant(params.amount > 0n, 'Amount must be greater than 0', { ...baseCtx, field: 'amount' });
      migrationInvariant(params.dstAddress.length > 0, 'To address is required', { ...baseCtx, field: 'dstAddress' });

      migrationInvariant(isUnifiedBnUSDMigrateParams(params), 'Invalid params', { ...baseCtx, field: 'params' });

      const { srcChainKey } = params;
      const { approval } = this.spoke.ask(srcChainKey);
      if (action === 'migrate') {
        // The hub's own bnUSD contract takes a migration from the hub, so there is nothing to approve there.
        migrationInvariant(approval && !isHubChainKeyType(srcChainKey), 'Invalid params for migrate action', {
          ...baseCtx,
          field: 'srcChainKey',
        });
      } else {
        migrationInvariant(approval, 'Invalid params or chain type for revert action', {
          ...baseCtx,
          field: 'srcChainKey',
        });
      }
      migrationInvariant(
        isUndefinedOrValidWalletProviderForChainKey(srcChainKey, _params.walletProvider),
        `Invalid wallet provider. Expected ${walletNameOf(srcChainKey)} wallet provider.`,
        { ...baseCtx, field: 'walletProvider' },
      );

      let spender: Address | undefined;
      if (isHubChainKeyType(srcChainKey)) {
        migrationInvariant(isAddress(params.srcAddress) && isAddress(params.srcbnUSD), 'Invalid hub address', {
          ...baseCtx,
          field: 'srcAddress',
        });
        spender = await this.hubSpenderOf(srcChainKey, params.srcAddress, action);
      }

      const result = await approval.grant(
        { chainKey: srcChainKey, token: params.srcbnUSD, amount: params.amount, owner: params.srcAddress, spender },
        _params,
      );
      if (!result.ok) return { ok: false, error: wrapApproveFailure(result.error) };
      return result;
    } catch (error) {
      if (isMigrationApproveError(error)) return { ok: false, error };
      return { ok: false, error: wrapApproveFailure(error) };
    }
  }

  /** Who pulls the bnUSD on the hub: its token contract for a migration, the caller's router for a revert. */
  private async hubSpenderOf(srcChainKey: HubChainKey, srcAddress: string, action: MigrationAction): Promise<Address> {
    if (action === 'revert') return await this.hubProvider.getUserRouter(srcAddress as Address);
    const bnUSD = this.config.getChainConfig(srcChainKey).supportedTokens.bnUSD?.address ?? '';
    migrationInvariant(isAddress(bnUSD), `bnUSD token not found for chain key: ${srcChainKey}`, {
      srcChainKey,
      field: 'bnUSDTokenAddress',
    });
    return bnUSD;
  }

  /**
   * Migrates bnUSD in either direction (inferred from which token is legacy), relaying via the hub.
   * When neither endpoint is Sonic it also waits for the hub → destination-spoke intent to execute.
   */
  async migratebnUSD<K extends Keys>(
    _params: UnifiedBnUSDMigrateAction<K, false>,
  ): Promise<Result<TxHashPair, MigrateOrchestrationError>> {
    return this.config.analytics.trackResult(
      'migration',
      'migratebnUSD',
      async () => {
        const { params, timeout } = _params;
        const baseCtx = {
          srcChainKey: params.srcChainKey,
          dstChainKey: params.dstChainKey,
          action: 'migratebnUSD' as const,
        };
        try {
          this.spoke.assertListed(params.srcChainKey, migrationInvariant, { ...baseCtx, field: 'srcChainKey' });
          const intentResult = await this.createMigratebnUSDIntent(_params);
          if (!intentResult.ok) return { ok: false, error: intentResult.error };

          const { tx: spokeTxHash, relayData: extraData } = intentResult.value;

          const verifyTxHashResult = await this.spoke.verifyTxHash({
            txHash: spokeTxHash,
            chainKey: params.srcChainKey,
          });

          if (!verifyTxHashResult.ok) {
            return {
              ok: false,
              error: verifyFailed('migration', verifyTxHashResult.error, baseCtx),
            };
          }

          const packetResult = await relayTxAndWaitPacket({
            srcTxHash: spokeTxHash,
            data: extraData,
            chainKey: params.srcChainKey,
            relayerApiEndpoint: this.relayerApiEndpoint,
            timeout,
          });

          if (!packetResult.ok) {
            return {
              ok: false,
              error: mapRelayFailure(packetResult.error, {
                feature: 'migration',
                action: baseCtx.action,
                srcChainKey: baseCtx.srcChainKey,
                dstChainKey: baseCtx.dstChainKey,
              }),
            };
          }

          // Hub leg bridges out to another spoke; failures here use phase='destinationExecution'.
          if (!(params.srcChainKey === ChainKeys.SONIC_MAINNET || params.dstChainKey === ChainKeys.SONIC_MAINNET)) {
            const execResult = await waitUntilIntentExecuted({
              intentRelayChainId: getIntentRelayChainId(ChainKeys.SONIC_MAINNET).toString(),
              srcTxHash: packetResult.value.dst_tx_hash,
              timeout: timeout,
              apiUrl: this.relayerApiEndpoint,
            });
            if (!execResult.ok) {
              return {
                ok: false,
                error: mapRelayFailure(execResult.error, {
                  feature: 'migration',
                  action: baseCtx.action,
                  srcChainKey: baseCtx.srcChainKey,
                  dstChainKey: baseCtx.dstChainKey,
                  phase: 'destinationExecution',
                }),
              };
            }
          }

          return { ok: true, value: { srcChainTxHash: spokeTxHash, dstChainTxHash: packetResult.value.dst_tx_hash } };
        } catch (error) {
          if (isMigrateOrchestrationError(error)) return { ok: false, error };
          return {
            ok: false,
            error: executionFailed('migration', error, baseCtx),
          };
        }
      },
      {
        start: () => ({
          srcChainKey: _params.params.srcChainKey,
          dstChainKey: _params.params.dstChainKey,
          srcAddress: _params.params.srcAddress,
          dstAddress: _params.params.dstAddress,
          srcbnUSD: _params.params.srcbnUSD,
          dstbnUSD: _params.params.dstbnUSD,
          amount: _params.params.amount,
        }),
        success: value => ({
          srcChainTxHash: value.srcChainTxHash,
          dstChainTxHash: value.dstChainTxHash,
        }),
        failure: error => ({ code: error.code }),
      },
    );
  }

  async createMigratebnUSDIntent<K extends Keys, Raw extends boolean>(
    _params: UnifiedBnUSDMigrateAction<K, Raw>,
  ): Promise<Result<IntentTxResult<K, Raw>, MigrationCreateIntentError>> {
    const { params, unchecked, skipSimulation } = _params;
    const baseCtx = {
      srcChainKey: params.srcChainKey,
      dstChainKey: params.dstChainKey,
      action: 'migratebnUSD' as const,
    };
    try {
      this.spoke.assertListed(params.srcChainKey, migrationInvariant, { ...baseCtx, field: 'srcChainKey' });
      if (!unchecked) {
        migrationInvariant(this.config.isValidSpokeChainKey(params.srcChainKey), 'Invalid spoke source chain key', {
          ...baseCtx,
          field: 'srcChainKey',
        });
        migrationInvariant(
          this.config.isValidSpokeChainKey(params.dstChainKey),
          'Invalid spoke destination chain key',
          {
            ...baseCtx,
            field: 'dstChainKey',
          },
        );
        migrationInvariant(params.srcbnUSD.length > 0, 'Legacy bnUSD token address is required', {
          ...baseCtx,
          field: 'srcbnUSD',
        });
        migrationInvariant(params.dstbnUSD.length > 0, 'New bnUSD token address is required', {
          ...baseCtx,
          field: 'dstbnUSD',
        });
        migrationInvariant(params.amount > 0, 'Amount must be greater than 0', { ...baseCtx, field: 'amount' });
        migrationInvariant(params.dstAddress.length > 0, 'Recipient address is required', {
          ...baseCtx,
          field: 'dstAddress',
        });
        migrationInvariant(
          !(isLegacybnUSDToken(params.srcbnUSD) && isLegacybnUSDToken(params.dstbnUSD)),
          'srcbnUSD and dstbnUSD cannot both be legacy bnUSD tokens',
          { ...baseCtx, field: 'tokens' },
        );
      }

      let migrationData: Hex;
      let direction: 'forward' | 'reverse';
      if (isLegacybnUSDToken(params.srcbnUSD)) {
        direction = 'forward';
        if (!unchecked) {
          migrationInvariant(
            isLegacybnUSDChainId(params.srcChainKey),
            'srcChainKey must be a legacy bnUSD chain (sui, stellar) if srcbnUSD is a legacy bnUSD token',
            { ...baseCtx, direction, field: 'srcChainKey' },
          );
          migrationInvariant(
            isNewbnUSDChainId(params.dstChainKey),
            'dstChainKey must be a new bnUSD chain if srcbnUSD is a legacy bnUSD token',
            { ...baseCtx, direction, field: 'dstChainKey' },
          );
        }

        migrationData = this.bnUSDMigrationService.migrateData({
          srcChainKey: params.srcChainKey,
          legacybnUSD: params.srcbnUSD,
          newbnUSD: params.dstbnUSD,
          dstChainKey: params.dstChainKey,
          amount: params.amount,
          dstAddress: encodeAddress(params.dstChainKey, params.dstAddress),
        });
      } else if (isLegacybnUSDToken(params.dstbnUSD)) {
        direction = 'reverse';
        if (!unchecked) {
          migrationInvariant(
            isLegacybnUSDChainId(params.dstChainKey),
            'dstChainKey must be a legacy bnUSD chain (sui, stellar) if dstbnUSD is a legacy bnUSD token',
            { ...baseCtx, direction, field: 'dstChainKey' },
          );
          migrationInvariant(
            isNewbnUSDToken(params.srcbnUSD),
            'srcbnUSD must be a new bnUSD token if dstbnUSD is a legacy bnUSD token',
            { ...baseCtx, direction, field: 'srcbnUSD' },
          );
          migrationInvariant(
            isNewbnUSDChainId(params.srcChainKey),
            'srcChainKey must be a new bnUSD chain if srcbnUSD is a new bnUSD token',
            { ...baseCtx, direction, field: 'srcChainKey' },
          );
        }

        migrationData = this.bnUSDMigrationService.revertMigrationData({
          srcChainKey: params.srcChainKey,
          legacybnUSD: params.dstbnUSD,
          newbnUSD: params.srcbnUSD,
          dstChainKey: params.dstChainKey,
          amount: params.amount,
          dstAddress: encodeAddress(params.dstChainKey, params.dstAddress),
        });
      } else {
        migrationInvariant(false, 'srcbnUSD or dstbnUSD must be a legacy bnUSD token', {
          ...baseCtx,
          field: 'tokens',
        });
      }

      const hubWalletAddress = await this.hubProvider.getUserHubWalletAddress(params.srcAddress, params.srcChainKey);

      const coreParams = {
        srcChainKey: params.srcChainKey,
        srcAddress: params.srcAddress as GetAddressType<K>,
        to: hubWalletAddress,
        token: params.srcbnUSD as GetTokenAddressType<K>,
        amount: params.amount,
        data: migrationData,
        skipSimulation,
      } as const;

      const txResult = await this.spoke.deposit(
        _params.raw
          ? {
              ...coreParams,
              raw: true,
            }
          : {
              ...coreParams,
              raw: false,
              walletProvider: _params.walletProvider as GetWalletProviderType<K>,
            },
      );

      if (!txResult.ok) {
        if (isMigrationCreateIntentError(txResult.error)) return { ok: false, error: txResult.error };
        return {
          ok: false,
          error: intentCreationFailed('migration', txResult.error, { ...baseCtx, direction }),
        };
      }

      return {
        ok: true,
        value: {
          tx: txResult.value satisfies DepositReturnType<K, Raw> as DepositReturnType<K, Raw>,
          relayData: { address: hubWalletAddress, payload: migrationData },
        },
      };
    } catch (error) {
      if (isMigrationCreateIntentError(error)) return { ok: false, error };
      return {
        ok: false,
        error: intentCreationFailed('migration', error, baseCtx),
      };
    }
  }
}
