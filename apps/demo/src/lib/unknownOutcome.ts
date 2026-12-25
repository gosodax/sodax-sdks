import { findIndeterminateOutcomeError } from '@sodax/dapp-kit';
import { useAppStore } from '@/zustand/useAppStore';

/** Opens `UnknownOutcomeDialog` when a send may have gone out, so no form sends it again before the user checks. */
export function holdIfMayHaveSent(error: unknown): void {
  if (findIndeterminateOutcomeError(error)) useAppStore.getState().setMayHaveSent(true);
}
