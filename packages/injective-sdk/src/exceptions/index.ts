/** Context attached to an exception: where it happened and, for chain errors, the module and ABCI code. */
export interface ErrorContext {
  code?: number;
  context?: string;
  contextModule?: string;
  contextCode?: number;
  /** Keep the raw message instead of extracting the chain's reason. */
  skipParsing?: boolean;
}

/**
 * Base for every error this package throws. Upstream's per-module error-message maps are not carried over:
 * chain errors keep the node's own reason (see {@link TransactionException}).
 */
export abstract class InjectiveException extends Error {
  public code?: number;
  public context?: string;
  public contextModule?: string;
  public contextCode?: number;
  public originalMessage: string;

  constructor(error: Error, context?: ErrorContext) {
    super(error.message);
    this.name = new.target.name;
    this.stack = error.stack;
    this.originalMessage = error.message;
    this.code = context?.code;
    this.context = context?.context;
    this.contextModule = context?.contextModule;
    this.contextCode = context?.contextCode;
  }
}

export class GeneralException extends InjectiveException {}

export class GrpcUnaryRequestException extends InjectiveException {}

export class HttpRequestException extends InjectiveException {}

export class WalletException extends InjectiveException {}

const parseErrorMessage = (message: string): string => {
  const [beforeIndex = '', afterIndex] = message.split('message index: 0:');
  const relevant = afterIndex ?? beforeIndex;
  const [actualMessage = ''] = relevant.split(': invalid request');

  return actualMessage.trim();
};

const getReason = (message: string): string | undefined => {
  const reason = /\[reason:"(.*?)"/.exec(message)?.[1];

  if (reason === undefined) {
    if (!message.includes('execute wasm contract failed')) {
      return undefined;
    }
    return /(.*?)execute wasm contract failed/
      .exec(message)?.[1]
      ?.replace('failed to execute message; message index: 0: ', '');
  }

  if (reason === 'execute wasm contract failed') {
    return /Generic error:(.*?): execute wasm/.exec(message)?.[1] || reason;
  }

  return reason;
};

/** A transaction the chain rejected. The message is the node's reason, stripped of the SDK's wrapping. */
export class TransactionException extends InjectiveException {
  constructor(error: Error, context?: ErrorContext) {
    super(error, context);
    if (context?.skipParsing) {
      return;
    }
    this.message = getReason(error.message) || parseErrorMessage(error.message);
    this.originalMessage = parseErrorMessage(error.message);
  }
}

export const isThrownException = (error: unknown): error is InjectiveException => error instanceof InjectiveException;
