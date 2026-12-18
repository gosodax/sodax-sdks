import { GrpcWebFetchTransport } from '@protobuf-ts/grpcweb-transport';
import { RpcError, type ServiceType, stackIntercept } from '@protobuf-ts/runtime-rpc';
import { GrpcUnaryRequestException, TransactionException } from '../../../exceptions/index.js';

const RETRY_ATTEMPTS = 3;
const RETRY_DELAY_MS = 1000;
/** gRPC status codes worth retrying: UNAVAILABLE, DEADLINE_EXCEEDED, RESOURCE_EXHAUSTED, ABORTED. */
const RETRYABLE_STATUS = new Set([
  '14',
  'UNAVAILABLE',
  '4',
  'DEADLINE_EXCEEDED',
  '8',
  'RESOURCE_EXHAUSTED',
  '10',
  'ABORTED',
]);

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

const isRetryable = (e: unknown): boolean => e instanceof RpcError && RETRYABLE_STATUS.has(String(e.code));

/** Chain errors carry `{key:"ABCICode" value:"…"}` / `{key:"Codespace" value:"…"}` in the gRPC message. */
const getAbciDetails = (message: string) => {
  const code = /{key:"ABCICode"[ \t]+value:"(.*?)"}/.exec(message)?.[1];
  const codespace = /{key:"Codespace"[ \t]+value:"(.*?)"}/.exec(message)?.[1];
  return code && codespace ? { contextCode: Number(code), contextModule: codespace } : undefined;
};

/** gRPC-web client base: one transport per endpoint, retries on transient statuses, typed Injective errors. */
export abstract class BaseGrpcConsumer {
  protected endpoint: string;
  protected abstract module: string;
  private metadata: Record<string, string> = {};
  private readonly transport: GrpcWebFetchTransport;

  constructor(endpoint: string) {
    this.endpoint = endpoint;
    this.transport = new GrpcWebFetchTransport({ baseUrl: endpoint });
  }

  public setMetadata(map: Record<string, string>): this {
    this.metadata = map;
    return this;
  }

  protected async executeGrpcCall<I extends object, O extends object>(
    service: ServiceType,
    methodName: string,
    input: I,
  ): Promise<O> {
    const method = service.methods.find(m => m.name === methodName);
    if (!method) {
      throw new Error(`${service.typeName} has no method ${methodName}`);
    }
    const call = () =>
      stackIntercept<I, O>('unary', this.transport, method, this.transport.mergeOptions({ meta: this.metadata }), input)
        .response;

    for (let attempt = 1; ; attempt++) {
      try {
        return await call();
      } catch (e) {
        if (attempt >= RETRY_ATTEMPTS || !isRetryable(e)) {
          this.handleGrpcError(e, method.localName);
        }
        await sleep(RETRY_DELAY_MS * attempt);
      }
    }
  }

  private handleGrpcError(e: unknown, context: string): never {
    const error = e instanceof Error ? e : new Error(String(e));
    const abci = getAbciDetails(error.message);

    if (abci) {
      throw new TransactionException(error, { context, ...abci });
    }

    const message =
      error.message.trim() || (e instanceof RpcError ? `${context} on ${this.module} failed with ${e.code}` : '');
    throw new GrpcUnaryRequestException(new Error(message), {
      context: `${context} (baseUrl: ${this.endpoint})`,
      contextModule: this.module,
    });
  }
}
