import type { StellarChainKey } from '@sodax/types';
import type { ChainApproval, ChainContract } from '../../shared/chain/ChainContract.js';
import { confirmByReceipt } from '../../shared/chain/confirmByReceipt.js';
import { assertSignerFor } from '../../shared/chain/signer.js';
import type { StellarSpokeService } from './StellarSpokeService.js';

/** A trustline lets an account hold a token at all: one transaction, with no spender and nothing to clear first. */
const trustlineApproval = (service: StellarSpokeService): ChainApproval<StellarChainKey> => ({
  gates: 'receipt',
  batch: null,
  // A trustline is asked for any asset: the ledger refuses one it does not know.
  isToken: () => true,
  isGranted: async ({ token, amount, owner }) => {
    try {
      return { ok: true, value: await service.hasSufficientTrustline(token, amount, owner) };
    } catch (error) {
      return { ok: false, error };
    }
  },
  grant: async ({ chainKey, token, amount, owner }, signer) => {
    try {
      assertSignerFor(chainKey, signer.walletProvider);
      const trustline = {
        ...signer,
        raw: signer.raw ?? false,
        srcAddress: owner,
        srcChainKey: chainKey,
        token,
        amount,
      };
      return { ok: true, value: await service.requestTrustline(trustline) };
    } catch (error) {
      return { ok: false, error };
    }
  },
  buildGrantTxs: async ({ chainKey, token, amount, owner }) => {
    try {
      const trustline = { srcAddress: owner, srcChainKey: chainKey, token, amount, raw: true } as const;
      return { ok: true, value: { approveTx: await service.requestTrustline<true>(trustline) } };
    } catch (error) {
      return { ok: false, error };
    }
  },
});

export const stellarContract = (service: StellarSpokeService) =>
  ({
    service,
    operations: service,
    settlement: { via: 'intentRelay' },
    approval: trustlineApproval(service),
    confirmBeforeRelay: confirmByReceipt(service),
    withdrawalLimits: null,
    simulationEncoding: null,
    rawSender: null,
  }) satisfies ChainContract<StellarChainKey>;
