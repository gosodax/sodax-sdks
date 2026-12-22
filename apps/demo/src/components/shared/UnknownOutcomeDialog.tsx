import React from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useAppStore } from '@/zustand/useAppStore';

/** Covers every page after a send whose outcome is unknown; only the user's confirmation closes it. */
export function UnknownOutcomeDialog() {
  const mayHaveSent = useAppStore(state => state.mayHaveSent);
  const setMayHaveSent = useAppStore(state => state.setMayHaveSent);

  return (
    <Dialog open={mayHaveSent}>
      <DialogContent hideClose>
        <DialogHeader>
          <DialogTitle>Your transaction may have been sent</DialogTitle>
          <DialogDescription>
            Its outcome is unknown. Check your wallet on the block explorer first: sending again could send it twice.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button onClick={() => setMayHaveSent(false)}>I checked — continue</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
