import { IndeterminateOutcomeError } from '@sodax/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BitcoinBroadcastRejectedError } from './bitcoin-mpc-esplora.js';
import {
  type BitcoinPaymentNetwork,
  type BitcoinPaymentStore,
  type SavedBitcoinPayment,
  sendSavedPayment,
} from './bitcoin-mpc-payment.js';

const NOW = 1_800_000_000;
const HOUR = 3_600;
const DAY = 86_400;
const PAYMENT: SavedBitcoinPayment = { txHash: 'aa', rawTx: '0100', order: { id: 1 }, deadline: NOW + 2 * HOUR };

/** The reader's storage: it keeps JSON, as `localStorage` or a database would. */
function storeWith(payment?: SavedBitcoinPayment) {
  let json = JSON.stringify(payment);
  const store = {
    load: () => (json === undefined ? undefined : JSON.parse(json)),
    save: vi.fn((next: SavedBitcoinPayment) => {
      json = JSON.stringify(next);
    }),
    clear: vi.fn((txHash: string) => {
      if (store.load()?.txHash === txHash) json = JSON.stringify(undefined);
    }),
  } satisfies BitcoinPaymentStore;
  return store;
}

/** Bitcoin: it knows a payment once it took it. */
function networkWith(overrides: Partial<BitcoinPaymentNetwork> = {}) {
  let known = false;
  return {
    isKnown: vi.fn(async () => known),
    isReplaced: vi.fn(async () => false),
    broadcast: vi.fn(async () => {
      known = true;
    }),
    notify: vi.fn(async () => {}),
    ...overrides,
  } satisfies BitcoinPaymentNetwork;
}

const unclear = () => new IndeterminateOutcomeError('timeout', { cause: undefined, txHash: PAYMENT.txHash });
const refusal = () => new Error('refused', { cause: new BitcoinBroadcastRejectedError('-26 min relay fee not met') });

beforeEach(() => {
  vi.useFakeTimers({ now: NOW * 1_000 });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('sendSavedPayment', () => {
  it('sends a new payment once, however often it runs', async () => {
    const store = storeWith(PAYMENT);
    const network = networkWith();
    await expect(sendSavedPayment(store, network)).resolves.toEqual({ ...PAYMENT, attempted: true, sent: true });
    await sendSavedPayment(store, network);
    expect(network.broadcast).toHaveBeenCalledTimes(1);
    expect(store.load()).toEqual({ ...PAYMENT, attempted: true, sent: true });
  });

  it('records the attempt before the first broadcast', async () => {
    const store = storeWith(PAYMENT);
    let savedAtSend: unknown;
    const broadcast = async () => {
      savedAtSend = store.load();
    };
    await sendSavedPayment(store, networkWith({ broadcast }));
    expect(savedAtSend).toEqual({ ...PAYMENT, attempted: true });
  });

  it('does not send a payment Bitcoin already has, and tells the relay about it', async () => {
    const store = storeWith(PAYMENT);
    const network = networkWith({ isKnown: async () => true });
    await sendSavedPayment(store, network);
    expect(network.broadcast).not.toHaveBeenCalled();
    expect(network.notify).toHaveBeenCalledWith(PAYMENT.txHash);
    expect(store.load()?.sent).toBe(true);
  });

  it('sends the same payment again after an unclear answer', async () => {
    const store = storeWith(PAYMENT);
    const broadcast = vi.fn<BitcoinPaymentNetwork['broadcast']>().mockRejectedValueOnce(unclear()).mockResolvedValue();
    const network = networkWith({ broadcast });
    await expect(sendSavedPayment(store, network)).rejects.toBeInstanceOf(IndeterminateOutcomeError);
    expect(store.load()).toEqual({ ...PAYMENT, attempted: true });
    await sendSavedPayment(store, network);
    expect(broadcast.mock.calls.map(([payment]) => payment.rawTx)).toEqual([PAYMENT.rawTx, PAYMENT.rawTx]);
  });

  it('changes nothing when Bitcoin cannot be read', async () => {
    const store = storeWith(PAYMENT);
    const network = networkWith({ isKnown: () => Promise.reject(new Error('503')) });
    await expect(sendSavedPayment(store, network)).rejects.toThrow('503');
    expect(network.broadcast).not.toHaveBeenCalled();
    expect(store.save).not.toHaveBeenCalled();
  });

  it('forgets a payment the node refused on its first try, but not one that was tried before', async () => {
    const first = storeWith(PAYMENT);
    const network = networkWith({ broadcast: () => Promise.reject(refusal()) });
    await expect(sendSavedPayment(first, network)).rejects.toThrow('refused');
    expect(first.load()).toBeUndefined();

    const tried = storeWith({ ...PAYMENT, attempted: true });
    await expect(sendSavedPayment(tried, network)).rejects.toThrow('refused');
    expect(tried.load()).toEqual({ ...PAYMENT, attempted: true });
  });

  it('sends a payment Bitcoin dropped again', async () => {
    const store = storeWith({ ...PAYMENT, attempted: true, sent: true });
    const network = networkWith();
    await expect(sendSavedPayment(store, network)).resolves.toMatchObject({ sent: true });
    expect(network.broadcast).toHaveBeenCalledTimes(1);
  });

  it('sends it again when nobody can say whether its coins were spent', async () => {
    const network = networkWith({ isReplaced: () => Promise.reject(new Error('503')) });
    await expect(sendSavedPayment(storeWith({ ...PAYMENT, attempted: true }), network)).resolves.toMatchObject({
      sent: true,
    });
    expect(network.broadcast).toHaveBeenCalledTimes(1);
  });

  it('hands over a payment Bitcoin took, also when Bitcoin or the store cannot be reached', async () => {
    const taken = { ...PAYMENT, attempted: true, sent: true };
    const offline = networkWith({ isKnown: () => Promise.reject(new Error('503')) });
    await expect(sendSavedPayment(storeWith(taken), offline)).resolves.toEqual(taken);

    const store = storeWith(PAYMENT);
    const network = networkWith();
    const breakStore = async () => {
      store.save.mockImplementation(() => {
        throw new Error('connection terminated');
      });
    };
    await expect(sendSavedPayment(store, { ...network, broadcast: breakStore })).resolves.toEqual(taken);
    expect(store.load()).toEqual({ ...PAYMENT, attempted: true });
  });

  it.each([
    ['a swap', PAYMENT],
    ['a bridge', { ...PAYMENT, deadline: undefined }],
  ])('lets go of %s once another transaction spent its coins', async (_label, payment) => {
    const store = storeWith({ ...payment, attempted: true });
    const network = networkWith({ isReplaced: async () => true });
    await expect(sendSavedPayment(store, network)).rejects.toThrow('never paid');
    expect(network.broadcast).not.toHaveBeenCalled();
    expect(store.load()).toBeUndefined();
  });

  it.each([
    ['is forgotten when it was never sent', {}, undefined, 'Nothing was paid'],
    ['stays saved when it may have been sent', { attempted: true }, 'aa', 'Look it up in a block explorer'],
    ['stays saved when Bitcoin dropped it', { attempted: true, sent: true }, 'aa', 'Look it up in a block explorer'],
  ])('too late, however long ago: a payment %s', async (_label, state, left, message) => {
    const store = storeWith({ ...PAYMENT, ...state });
    vi.setSystemTime((NOW + 30 * DAY) * 1_000);
    const network = networkWith();
    await expect(sendSavedPayment(store, network)).rejects.toThrow(message);
    expect(network.broadcast).not.toHaveBeenCalled();
    expect(store.load()?.txHash).toBe(left);
  });

  it('keeps a payment Bitcoin shows, however late', async () => {
    const store = storeWith({ ...PAYMENT, attempted: true, sent: true });
    vi.setSystemTime((NOW + 3 * DAY) * 1_000);
    await expect(sendSavedPayment(store, networkWith({ isKnown: async () => true }))).resolves.toMatchObject({
      sent: true,
    });
    expect(store.load()).toBeDefined();
  });

  it('never gives up on a payment without a deadline', async () => {
    const { deadline: _deadline, ...bridge } = PAYMENT;
    const store = storeWith({ ...bridge, attempted: true });
    vi.setSystemTime((NOW + 3 * DAY) * 1_000);
    const network = networkWith();
    await sendSavedPayment(store, network);
    expect(network.broadcast).toHaveBeenCalledTimes(1);
  });

  it('leaves a payment that replaced this one meanwhile alone', async () => {
    const newer = { ...PAYMENT, txHash: 'bb' };
    const store = storeWith(PAYMENT);
    const replace = async () => {
      store.save(newer);
      return false;
    };
    const network = networkWith({ isKnown: replace });
    await expect(sendSavedPayment(store, network)).rejects.toThrow('no longer the saved');
    expect(network.broadcast).not.toHaveBeenCalled();

    const during = storeWith(PAYMENT);
    await sendSavedPayment(during, networkWith({ broadcast: async () => during.save(newer) }));
    expect(during.load()).toEqual(newer);
  });

  it('refuses when nothing is saved', async () => {
    await expect(sendSavedPayment(storeWith(), networkWith())).rejects.toThrow('no saved Bitcoin payment');
  });
});
