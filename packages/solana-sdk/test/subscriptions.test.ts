import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { createConnection } from '../src/index.js';
import { CommonClient } from '../src/on-demand/rpc-websockets.js';

/** Accepts every subscription with the id 77 and lets tests play the server. */
class FakeSocket extends EventTarget {
  static opened: FakeSocket[] = [];
  static refuses = false;
  readyState = 0;
  readonly sent: { id?: number; method: string; params?: unknown }[] = [];

  constructor(readonly url: string) {
    super();
    FakeSocket.opened.push(this);
    queueMicrotask(() => {
      if (FakeSocket.refuses) return this.close(1006);
      this.readyState = 1;
      this.dispatchEvent(new Event('open'));
    });
  }

  send(text: string) {
    const request = JSON.parse(text);
    this.sent.push(request);
    if (request.id !== undefined) queueMicrotask(() => this.receive({ jsonrpc: '2.0', id: request.id, result: 77 }));
  }

  receive(message: object) {
    this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(message) }));
  }

  close(code = 1000) {
    this.readyState = 3;
    this.dispatchEvent(Object.assign(new Event('close'), { code, reason: '' }));
  }
}

const socket = (index = -1): FakeSocket => {
  const found = FakeSocket.opened.at(index);
  if (!found) throw new Error('No socket was opened');
  return found;
};
const methods = (index = -1) => socket(index).sent.map(({ method }) => method);
const slot = (value: number) => ({ parent: value - 1, root: value - 32, slot: value });
const notifySlot = (value: number) =>
  socket().receive({ jsonrpc: '2.0', method: 'slotNotification', params: { subscription: 77, result: slot(value) } });

// Loading web3.js on a busy machine can outlast the one second `vi.waitFor` allows.
beforeAll(async () => {
  await import('../src/on-demand/web3.js');
}, 30_000);
beforeEach(() => {
  FakeSocket.opened = [];
  FakeSocket.refuses = false;
  vi.stubGlobal('WebSocket', FakeSocket);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('delivers notifications until the listener is removed', async () => {
  const connection = createConnection('https://rpc.example');
  const onSlot = vi.fn();
  const id = connection.onSlotChange(onSlot);
  await vi.waitFor(() => expect(methods()).toEqual(['slotSubscribe']));
  await vi.waitFor(() => {
    notifySlot(100);
    expect(onSlot).toHaveBeenCalledWith(slot(100));
  });
  expect(socket().url).toBe('wss://rpc.example');

  await connection.removeSlotChangeListener(id);
  expect(socket().sent.at(-1)).toMatchObject({ method: 'slotUnsubscribe', params: [77] });
});

it('reconnects and subscribes again after the connection drops', async () => {
  const connection = createConnection('https://rpc.example');
  const onSlot = vi.fn();
  connection.onSlotChange(onSlot);
  await vi.waitFor(() => expect(methods()).toEqual(['slotSubscribe']));

  vi.useFakeTimers();
  socket().close(1006);
  await vi.advanceTimersByTimeAsync(1000);

  expect(FakeSocket.opened).toHaveLength(2);
  expect(methods()).toEqual(['slotSubscribe']);
  notifySlot(200);
  expect(onSlot).toHaveBeenLastCalledWith(slot(200));
});

it('logs a subscription that fails to start, and rejects when it is removed', async () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
  const connection = createConnection('https://rpc.example');
  const noKey = JSON.parse('null');

  const id = connection.onAccountChange(noKey, () => {});

  await vi.waitFor(() =>
    expect(logged).toHaveBeenCalledWith('Solana onAccountChange subscription failed', expect.any(TypeError)),
  );
  await expect(connection.removeAccountChangeListener(id)).rejects.toThrow(TypeError);
});

it('gives up after `max_reconnects`, stays closed after a normal close, and rejects failed calls', async () => {
  vi.useFakeTimers();
  const open = (url: string) => new WebSocket(url);
  const client = new CommonClient(open, 'wss://rpc.example', { max_reconnects: 2 });
  FakeSocket.refuses = true;
  await vi.advanceTimersByTimeAsync(10_000);
  expect(FakeSocket.opened).toHaveLength(3);
  await expect(client.call('slotSubscribe')).rejects.toThrow('socket not ready');

  FakeSocket.refuses = false;
  client.connect();
  const failed = client.call('nope');
  const { id } = socket().sent[0] ?? {};
  socket().receive({ jsonrpc: '2.0', id, error: { code: -32601, message: 'Method not found' } });
  await expect(failed).rejects.toEqual({ code: -32601, message: 'Method not found' });
  client.close();
  await vi.advanceTimersByTimeAsync(5000);
  expect(FakeSocket.opened).toHaveLength(4);
});
