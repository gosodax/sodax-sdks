import { useCallback, useRef, useState } from 'react';
import { ChainTypeArr, type ChainType } from '@sodax/types';
import type { XAccount } from '@/types/index.js';
import type { IXConnector } from '@/types/interfaces.js';
import { assert } from '@/shared/guards.js';
import { matchesConnectorIdentifier } from '@/utils/matchConnectorIdentifier.js';
import { useXConnect } from './useXConnect.js';
import { useXConnections } from './useXConnections.js';
import { useXConnectorsByChain } from './useXConnectorsByChain.js';
import type { BatchOperationStatus } from '@/types/batchStatus.js';

/** Per-target event emitted by `onProgress`, for rendering live progress instead of waiting on `run()`. */
export type BatchConnectProgressEvent =
  | { chainType: ChainType; outcome: 'success' }
  | { chainType: ChainType; outcome: 'failure'; error: Error }
  | { chainType: ChainType; outcome: 'skipped' };

export type BatchConnectResult = {
  /** Chain types where the connect attempt succeeded. */
  successful: ChainType[];
  /** Chain types where every matching connector failed, paired with the last raw error. */
  failed: Array<{ chainType: ChainType; error: Error }>;
  /** Chain types skipped because `{ skipConnected: true }` and an account was already present. */
  skipped: ChainType[];
};

export type UseBatchConnectOptions = {
  /**
   * Wallet brands (e.g. `'hana'`), matched as in {@link matchesConnectorIdentifier}. Order is priority per chain: a
   * later brand is tried only when an earlier one fails.
   *
   * @example ['hana', 'phantom'] // prefer Hana; fall back to Phantom where Hana fails or is unavailable
   */
  connectors: readonly string[];
  /** Skip chains whose account is already connected at `run()` time. */
  skipConnected?: boolean;
  /** Fires per attempt. Errors it throws are logged and never fail the batch. */
  onProgress?: (event: BatchConnectProgressEvent) => void;
};

export type UseBatchConnectResult = {
  run: () => Promise<BatchConnectResult>;
  status: BatchOperationStatus;
  result: BatchConnectResult | null;
  /** Clears `status` and `result` but does not abort a running batch, which repopulates both when it settles. */
  reset: () => void;
};

type BatchConnectTarget = {
  chainType: ChainType;
  connector: IXConnector;
};

/** Emits every matching connector per chain in identifier order, which the runner treats as priority. */
export function resolveBatchTargets(
  connectors: readonly string[],
  connectorsByChain: Partial<Record<ChainType, IXConnector[]>>,
): BatchConnectTarget[] {
  const targets: BatchConnectTarget[] = [];
  for (const chainType of ChainTypeArr) {
    const chainConnectors = connectorsByChain[chainType];
    if (!chainConnectors?.length) continue;
    for (const identifier of connectors) {
      const match = chainConnectors.find(c => matchesConnectorIdentifier(c, identifier));
      if (match) targets.push({ chainType, connector: match });
    }
  }
  return targets;
}

/**
 * Tries each chain's targets in order until one connects, so the happy path opens one popup per chain. A chain is
 * reported as failed only once all its targets are exhausted.
 */
export async function runBatchConnect(
  targets: readonly BatchConnectTarget[],
  helpers: {
    connect: (connector: IXConnector) => Promise<XAccount | undefined>;
    isConnected: (chainType: ChainType) => boolean;
    skipConnected: boolean;
    onProgress?: (event: BatchConnectProgressEvent) => void;
  },
): Promise<BatchConnectResult> {
  const successful: ChainType[] = [];
  const failed: BatchConnectResult['failed'] = [];
  const skipped: ChainType[] = [];
  const finalized = new Set<ChainType>();
  // Dropped if a later target for the same chain succeeds.
  const pendingError = new Map<ChainType, Error>();

  const emit = (event: BatchConnectProgressEvent): void => {
    if (!helpers.onProgress) return;
    try {
      helpers.onProgress(event);
    } catch (err) {
      console.error('[useBatchConnect] onProgress threw:', err);
    }
  };

  for (const target of targets) {
    if (finalized.has(target.chainType)) continue;

    if (helpers.skipConnected && helpers.isConnected(target.chainType)) {
      skipped.push(target.chainType);
      finalized.add(target.chainType);
      emit({ chainType: target.chainType, outcome: 'skipped' });
      continue;
    }

    try {
      await helpers.connect(target.connector);
      successful.push(target.chainType);
      finalized.add(target.chainType);
      pendingError.delete(target.chainType);
      emit({ chainType: target.chainType, outcome: 'success' });
    } catch (raw) {
      const error = raw instanceof Error ? raw : new Error(String(raw));
      pendingError.set(target.chainType, error);
      emit({ chainType: target.chainType, outcome: 'failure', error });
      // Not finalized: a later target for the same chain may still recover.
    }
  }

  for (const [chainType, error] of pendingError) {
    if (!finalized.has(chainType)) failed.push({ chainType, error });
  }

  return { successful, failed, skipped };
}

/**
 * Connects every chain that has a connector matching one of the given wallet brands. Runs sequentially because
 * extensions share popup singletons; failures land in `result.failed`, never thrown from `run()`.
 *
 * @example
 * const { run, status, result } = useBatchConnect({ connectors: ['hana'], skipConnected: true });
 * await run();
 */
export function useBatchConnect({
  connectors,
  skipConnected = false,
  onProgress,
}: UseBatchConnectOptions): UseBatchConnectResult {
  assert(Array.isArray(connectors), 'useBatchConnect: connectors must be an array');
  const { mutateAsync: connect } = useXConnect();
  const xConnectorsByChain = useXConnectorsByChain();
  const xConnections = useXConnections();

  const [status, setStatus] = useState<BatchOperationStatus>('idle');
  const [result, setResult] = useState<BatchConnectResult | null>(null);
  const inFlightRef = useRef<Promise<BatchConnectResult> | null>(null);

  // Kept in a ref: consumers pass inline functions, which would otherwise rebuild `run` on every render.
  const onProgressRef = useRef(onProgress);
  onProgressRef.current = onProgress;

  const run = useCallback(async (): Promise<BatchConnectResult> => {
    // Extensions share popup singletons, so a second batch would race the first.
    if (inFlightRef.current) return inFlightRef.current;

    const batchPromise = (async () => {
      setStatus('running');
      const targets = resolveBatchTargets(connectors, xConnectorsByChain);
      const finalResult = await runBatchConnect(targets, {
        connect,
        isConnected: chainType => !!xConnections[chainType]?.xAccount.address,
        skipConnected,
        onProgress: event => onProgressRef.current?.(event),
      });
      setResult(finalResult);
      setStatus('done');
      return finalResult;
    })();

    inFlightRef.current = batchPromise;
    try {
      return await batchPromise;
    } finally {
      inFlightRef.current = null;
    }
  }, [connect, connectors, xConnectorsByChain, xConnections, skipConnected]);

  const reset = useCallback(() => {
    setStatus('idle');
    setResult(null);
  }, []);

  return { run, status, result, reset };
}
