import { EventEmitter } from 'eventemitter3';
import { isObjectOf } from '../rpc/guards.js';

type Options = {
  autoconnect?: boolean;
  reconnect?: boolean;
  reconnect_interval?: number;
  max_reconnects?: number;
};
type PendingCall = { resolve(result: unknown): void; reject(error: unknown): void };

const NORMAL_CLOSURE = 1000;
const isObject = isObjectOf<object>({});

/** Named as web3.js imports it: opens the socket for `CommonClient`. */
export const WebSocket = (url: string): globalThis.WebSocket => new globalThis.WebSocket(url);

/**
 * JSON-RPC over a WebSocket, for the bundled web3.js. Replaces `rpc-websockets`, whose LGPL license
 * would extend to every package this file ships in.
 */
export class CommonClient extends EventEmitter {
  readonly #open: (url: string) => globalThis.WebSocket;
  readonly #url: string;
  readonly #options: Required<Options>;
  readonly #nextId: (method: string, params: unknown) => number | string;
  readonly #pending = new Map<number | string, PendingCall>();
  #socket: globalThis.WebSocket | undefined;
  #reconnects = 0;
  #lastId = 0;

  constructor(
    open: (url: string) => globalThis.WebSocket,
    url: string,
    options: Options = {},
    nextId?: (method: string, params: unknown) => number | string,
  ) {
    super();
    this.#open = open;
    this.#url = url;
    this.#options = { autoconnect: true, reconnect: true, reconnect_interval: 1000, max_reconnects: 5, ...options };
    this.#nextId = nextId ?? (() => ++this.#lastId);
    if (this.#options.autoconnect) this.connect();
  }

  connect(): void {
    if (this.#socket) return;
    const socket = this.#open(this.#url);
    this.#socket = socket;
    socket.addEventListener('open', () => {
      this.#reconnects = 0;
      this.emit('open');
    });
    socket.addEventListener('message', ({ data }) => this.#onMessage(data));
    socket.addEventListener('error', event => {
      const message = 'message' in event && typeof event.message === 'string' ? event.message : 'connection failed';
      this.emit('error', new Error(message));
    });
    socket.addEventListener('close', ({ code, reason }) => this.#onClose(code, reason));
  }

  async call(method: string, params?: unknown): Promise<unknown> {
    const id = this.#nextId(method, params);
    return new Promise((resolve, reject) => {
      this.#pending.set(id, { resolve, reject });
      this.#send({ jsonrpc: '2.0', method, params, id });
    });
  }

  async notify(method: string, params?: unknown): Promise<void> {
    this.#send({ jsonrpc: '2.0', method, params });
  }

  close(code = NORMAL_CLOSURE, reason?: string): void {
    this.#socket?.close(code, reason);
  }

  #send(message: object): void {
    if (!this.#socket) throw new Error('socket not ready');
    this.#socket.send(JSON.stringify(message));
  }

  #onMessage(data: unknown): void {
    if (typeof data !== 'string') return;
    let message: unknown;
    try {
      message = JSON.parse(data);
    } catch {
      return;
    }
    if (!isObject(message)) return;
    if ('method' in message && typeof message.method === 'string') {
      this.emit(message.method, 'params' in message ? message.params : undefined);
      return;
    }
    if (!('id' in message) || (typeof message.id !== 'number' && typeof message.id !== 'string')) return;
    const call = this.#pending.get(message.id);
    this.#pending.delete(message.id);
    if ('error' in message && message.error) call?.reject(message.error);
    else call?.resolve('result' in message ? message.result : undefined);
  }

  #onClose(code: number, reason: string): void {
    this.#socket = undefined;
    this.#pending.clear(); // web3.js subscribes again after a reconnect
    this.emit('close', code, reason);
    const { reconnect, reconnect_interval, max_reconnects } = this.#options;
    if (code === NORMAL_CLOSURE || !reconnect || this.#reconnects >= max_reconnects) return;
    this.#reconnects++;
    setTimeout(() => this.connect(), reconnect_interval);
  }
}
