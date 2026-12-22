import { useCallback, useRef, useState } from 'react';
import { ChainTypeArr, type ChainType } from '@sodax/types';
import type { XConnection } from '@/types/index.js';
import type { IXConnector } from '@/types/interfaces.js';
import { matchesConnectorIdentifier } from '@/utils/matchConnectorIdentifier.js';
import { useXDisconnect, type UseXDisconnectArgs } from './useXDisconnect.js';
import { useXConnections } from './useXConnections.js';
import { useXConnectorsByChain } from './useXConnectorsByChain.js';
import type { BatchOperationStatus } from '@/types/batchStatus.js';

export type BatchDisconnectProgressEvent =
  | { chainType: ChainType; outcome: 'success' }
  | { chainType: ChainType; outcome: 'failure'; error: Error };

export type BatchDisconnectResult = {
  /** Chain types where disconnect succeeded. */
  successful: ChainType[];
  /** Chain types where disconnect threw, paired with the raw error. */
  failed: Array<{ chainType: ChainType; error: Error }>;
};

export type UseBatchDisconnectOptions = {
  /**
   * Wallet brands (e.g. `'hana'`), matched as in {@link matchesConnectorIdentifier}: disconnects only chains whose
   * active connector matches one. Omit to disconnect every connected chain.
   */
  connectors?: readonly string[];
  /** Fires once per target. Errors it throws are logged and never fail the batch. */
  onProgress?: (event: BatchDisconnectProgressEvent) => void;
};

export type UseBatchDisconnectResult = {
  run: () => Promise<BatchDisconnectResult>;
  status: BatchOperationStatus;
  result: BatchDisconnectResult | null;
  /** Clears `status` and `result` but does not abort a running batch, which repopulates both when it settles. */
  reset: () => void;
};

/**
 * Connected chains whose active connector matches an identifier, or every connected chain when `connectors` is omitted.
 */
export function resolveDisconnectTargets(
  connectors: readonly string[] | undefined,
  xConnections: Partial<Record<ChainType, XConnection>>,
  xConnectorsByChain: Partial<Record<ChainType, IXConnector[]>>,
): ChainType[] {
  const targets: ChainType[] = [];
  for (const chainType of ChainTypeArr) {
    const connection = xConnections[chainType];
    if (!connection?.xAccount.address) continue;
    if (!connectors) {
      targets.push(chainType);
      continue;
    }
    const activeConnector = xConnectorsByChain[chainType]?.find(c => c.id === connection.xConnectorId);
    if (!activeConnector) continue;
    if (connectors.some(identifier => matchesConnectorIdentifier(activeConnector, identifier))) {
      targets.push(chainType);
    }
  }
  return targets;
}

/** Disconnects one chain at a time; a throwing `onProgress` is logged, never propagated. */
export async function runBatchDisconnect(
  chainTypes: readonly ChainType[],
  disconnect: (args: UseXDisconnectArgs) => Promise<void>,
  onProgress?: (event: BatchDisconnectProgressEvent) => void,
): Promise<BatchDisconnectResult> {
  const successful: ChainType[] = [];
  const failed: BatchDisconnectResult['failed'] = [];

  const emit = (event: BatchDisconnectProgressEvent): void => {
    if (!onProgress) return;
    try {
      onProgress(event);
    } catch (err) {
      console.error('[useBatchDisconnect] onProgress threw:', err);
    }
  };

  for (const chainType of chainTypes) {
    try {
      await disconnect({ xChainType: chainType });
      successful.push(chainType);
      emit({ chainType, outcome: 'success' });
    } catch (raw) {
      const error = raw instanceof Error ? raw : new Error(String(raw));
      failed.push({ chainType, error });
      emit({ chainType, outcome: 'failure', error });
    }
  }

  return { successful, failed };
}

/**
 * Disconnects chains sequentially, optionally only those on a given wallet. Errors are collected, not thrown, and
 * calling `run()` while a batch is in flight returns the same promise.
 *
 * @example
 * const { run } = useBatchDisconnect({ connectors: ['hana'] }); // omit `connectors` for every chain
 * await run();
 */
export function useBatchDisconnect({
  connectors,
  onProgress,
}: UseBatchDisconnectOptions = {}): UseBatchDisconnectResult {
  const disconnect = useXDisconnect();
  const xConnections = useXConnections();
  const xConnectorsByChain = useXConnectorsByChain();

  const [status, setStatus] = useState<BatchOperationStatus>('idle');
  const [result, setResult] = useState<BatchDisconnectResult | null>(null);
  const inFlightRef = useRef<Promise<BatchDisconnectResult> | null>(null);

  const onProgressRef = useRef(onProgress);
  onProgressRef.current = onProgress;

  const run = useCallback(async (): Promise<BatchDisconnectResult> => {
    if (inFlightRef.current) return inFlightRef.current;

    const batchPromise = (async () => {
      setStatus('running');
      const targets = resolveDisconnectTargets(connectors, xConnections, xConnectorsByChain);
      const finalResult = await runBatchDisconnect(targets, disconnect, event => onProgressRef.current?.(event));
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
  }, [connectors, disconnect, xConnections, xConnectorsByChain]);

  const reset = useCallback(() => {
    setStatus('idle');
    setResult(null);
  }, []);

  return { run, status, result, reset };
}
