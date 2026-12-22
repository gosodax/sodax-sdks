import type { TransactionResponse } from './types.js';

export class SolanaJSONRPCError extends Error {
  override readonly name = 'SolanaJSONRPCError';
  readonly code: unknown;
  readonly data?: unknown;

  constructor({ code, message, data }: { code: unknown; message: string; data?: unknown }, customMessage: string) {
    super(`${customMessage}: ${message}`);
    this.code = code;
    this.data = data;
  }
}

type SendTransactionErrorArgs = {
  action: 'send' | 'simulate';
  transactionMessage: string;
  logs?: string[];
};

type TransactionReader = { getTransaction(signature: string): Promise<TransactionResponse | null> };

/** The RPC node rejected a transaction, usually in its preflight simulation. */
export class SendTransactionError extends Error {
  readonly transactionError: { message: string; logs?: string[] };

  constructor({ action, transactionMessage, logs }: SendTransactionErrorArgs) {
    const logsText = logs ? `Logs: \n${JSON.stringify(logs.slice(-10), null, 2)}. ` : '';
    const guide = '\nCatch the `SendTransactionError` and call `getLogs()` on it for full details.';
    super(
      action === 'send'
        ? `Transaction  resulted in an error. \n${transactionMessage}. ${logsText}${guide}`
        : `Simulation failed. \nMessage: ${transactionMessage}. \n${logsText}${guide}`,
    );
    this.transactionError = { message: transactionMessage, logs };
  }

  get logs(): string[] | undefined {
    return this.transactionError.logs;
  }

  async getLogs(connection: TransactionReader): Promise<string[]> {
    const logs = this.logs ?? (await connection.getTransaction(''))?.meta?.logMessages;
    if (!logs) throw new Error('Log messages not found');
    return logs;
  }
}

export class TransactionExpiredBlockheightExceededError extends Error {
  override readonly name = 'TransactionExpiredBlockheightExceededError';

  constructor(readonly signature: string) {
    super(`Signature ${signature} has expired: block height exceeded.`);
  }
}
