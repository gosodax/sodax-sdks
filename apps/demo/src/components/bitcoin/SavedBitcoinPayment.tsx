import type { BitcoinPayment } from '@sodax/dapp-kit';
import React from 'react';
import { Button } from '@/components/ui/button';
import { formatMutationFailureMessage } from '@/lib/utils';

/** The signed Bitcoin payment of an API swap or bridge, kept until SODAX has finished with it. */
export function SavedBitcoinPayment<Order>({
  bitcoin: { payment, pay, resume, clear },
}: {
  bitcoin: BitcoinPayment<Order>;
}) {
  const isBusy = pay.isPending || resume.isPending;
  const { error } = resume.submittedAt > pay.submittedAt ? resume : pay;
  const errorText = error && !isBusy && (
    <div className="text-red-500 wrap-anywhere">{formatMutationFailureMessage(error, 'Sending failed')}</div>
  );
  const forget = () => {
    if (payment) clear(payment.txHash);
    pay.reset();
    resume.reset();
  };

  if (!payment) {
    // The dialog is closed by now, so this is the only place that says why the payment is gone.
    return errorText ? (
      <div className="w-full min-w-0 space-y-2 rounded-lg border p-3 text-sm">
        {errorText}
        <Button size="sm" variant="outline" onClick={forget}>
          Dismiss
        </Button>
      </div>
    ) : null;
  }

  return (
    <div className="w-full min-w-0 space-y-2 rounded-lg border p-3 text-sm">
      <div className="font-medium">Bitcoin payment</div>
      <div className="break-all">{payment.txHash}</div>
      <div>
        {isBusy
          ? 'Sending it…'
          : payment.sent
            ? 'Bitcoin has it. Forget it once the funds arrive, or your BTC comes back.'
            : payment.attempted
              ? 'Bitcoin may have it. Do not pay again: resume it.'
              : 'Signed, but not sent yet.'}
      </div>
      {errorText}
      <div className="flex gap-2">
        <Button size="sm" onClick={() => resume.mutate()} disabled={isBusy}>
          {payment.sent ? 'Submit again' : 'Resume'}
        </Button>
        <Button size="sm" variant="outline" onClick={forget} disabled={isBusy}>
          Forget
        </Button>
      </div>
    </div>
  );
}
