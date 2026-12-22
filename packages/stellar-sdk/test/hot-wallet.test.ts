// @vitest-environment happy-dom
import { base58 } from '@scure/base';
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest';
import { RequestFailed, requestHotWallet, requestIdOf } from '../src/hot-wallet.js';
import { HotWalletModule } from '../src/vendor/stellar-wallets-kit/modules/hotwallet.module.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
const answer = (value: object) => Response.json({ data: JSON.stringify(value) });
const wallet = new HotWalletModule();
let setWidgetUrl: MockInstance<(url: string) => void>;

beforeEach(() => {
  vi.useFakeTimers();
  setWidgetUrl = vi.spyOn(HTMLIFrameElement.prototype, 'src', 'set').mockImplementation(() => {}); // Keeps happy-dom from loading the page
  vi.stubGlobal('fetch', fetchMock.mockReset());
});

afterEach(() => {
  document.querySelector('iframe')?.parentElement?.click();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  Reflect.deleteProperty(window, 'hotExtension');
  Reflect.deleteProperty(window, 'Telegram');
});

it('hashes a request to the id @hot-wallet/sdk 1.0.11 gives it', () => {
  // Captured from @hot-wallet/sdk
  const query =
    'JWE1MVxfUyCX2XHogJT3NgtRX856rzHkTLw3T31NkGBCuA2jYCTmRcxDfRvy734Y23mX4j9bAYfcmR4B8U43JHEnkvoTugXcDiCFp3E1vQ2uvjCpJfKQLApogQwyH6wFj4KGwFMDCSpC9UHCVmSPKY4THjBoLF25NCZ4ySgZhHiUA2AACXZh5PRFY3GgMcH2tT6b4v9UuDfNU7YhS6wXh7Wp9TEQjxdkEYutWHVJyb1HWCByARTdAeoGNBGJhnvXCnyW3uSHyrcpcpBtMpom5jRW96ZuMbpY92U';
  expect(requestIdOf(query)).toBe('Jx1TrXhc3hm+N');
});

describe('through the proxy', () => {
  it('posts the request, shows the widget and polls until the user answers', async () => {
    fetchMock
      .mockResolvedValueOnce(new Response())
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(new Response('not found', { status: 404 }))
      .mockResolvedValueOnce(answer({ success: true, payload: { signedTxXdr: 'SIGNED' } }));

    const signed = wallet.signTransaction('XDR', { address: 'GABC' });
    await vi.advanceTimersByTimeAsync(0);

    const [url, init] = fetchMock.mock.calls[0] ?? [];
    const query: string = JSON.parse(String(init?.body)).data;
    const requestId = requestIdOf(query);
    expect(url).toBe(`https://h4n.app/${requestId}/request`);
    expect(JSON.parse(new TextDecoder().decode(base58.decode(query)))).toEqual({
      inside: false,
      origin: location.href,
      $hot: true,
      method: 'stellar:signTransaction',
      request: { xdr: 'XDR', accountToSign: 'GABC' },
      id: expect.stringMatching(UUID),
      _id: expect.stringMatching(UUID),
    });
    expect(setWidgetUrl).toHaveBeenLastCalledWith(
      `https://hot-labs.org/hot-widget/index.html?hotconnect-${base58.encode(new TextEncoder().encode(requestId))}`,
    );

    await vi.advanceTimersByTimeAsync(9000);
    expect(await signed).toEqual({ signedTxXdr: 'SIGNED' });
    expect(fetchMock.mock.calls.slice(1).map(([polled]) => polled)).toEqual(
      Array.from({ length: 3 }, () => `https://h4n.app/${requestId}/response`),
    );
    expect(document.querySelector('iframe')).toBeNull();
  });

  it('opens the Telegram app instead of the widget inside Telegram', async () => {
    const openTelegramLink = vi.fn();
    Reflect.set(window, 'Telegram', { WebApp: { openTelegramLink } });
    fetchMock
      .mockResolvedValueOnce(new Response())
      .mockResolvedValueOnce(answer({ success: true, payload: { address: 'GABC' } }));

    const address = wallet.getAddress();
    await vi.advanceTimersByTimeAsync(3000);

    expect(await address).toEqual({ address: 'GABC' });
    expect(openTelegramLink).toHaveBeenCalledWith(
      expect.stringMatching(/^https:\/\/t\.me\/herewalletbot\/app\?startapp=hotconnect-\w+$/),
    );
    expect(document.querySelector('iframe')).toBeNull();
  });

  it('rejects when the user declines or the proxy refuses the request', async () => {
    fetchMock
      .mockResolvedValueOnce(new Response())
      .mockResolvedValueOnce(answer({ success: false, payload: 'User rejected' }));
    const declined = expect(wallet.signMessage('hi')).rejects.toEqual(new RequestFailed('User rejected'));
    await vi.advanceTimersByTimeAsync(3000);
    await declined;

    fetchMock.mockResolvedValueOnce(new Response('too large', { status: 413 }));
    await expect(wallet.getAddress()).rejects.toThrow('too large');
  });

  it('closes the widget when the user clicks outside it or it asks to close', async () => {
    const postClose = (source: Window | null | undefined, origin = 'https://hot-labs.org') =>
      window.dispatchEvent(new MessageEvent('message', { data: 'hot-close', source: source ?? null, origin }));
    for (const close of [
      () => document.querySelector('iframe')?.parentElement?.click(),
      () => postClose(document.querySelector('iframe')?.contentWindow),
    ]) {
      fetchMock.mockResolvedValueOnce(new Response());
      void requestHotWallet('stellar:getAddress', {});
      await vi.advanceTimersByTimeAsync(0);
      expect(document.querySelectorAll('iframe')).toHaveLength(1);
      postClose(null);
      postClose(document.querySelector('iframe')?.contentWindow, 'https://evil.example');
      expect(document.querySelectorAll('iframe')).toHaveLength(1);
      close();
      expect(document.querySelector('iframe')).toBeNull();
    }
  });
});

it('uses the browser extension when there is one', async () => {
  const request = vi.fn().mockResolvedValue({ address: 'GABC' });
  Reflect.set(window, 'hotExtension', { request });

  expect(await wallet.getAddress()).toEqual({ address: 'GABC' });
  expect(request).toHaveBeenCalledWith('stellar:getAddress', {});
  expect(fetchMock).not.toHaveBeenCalled();
});

it('asks the HOT app when this page runs inside it, and ignores other requests and other origins', async () => {
  const HOT_ORIGIN = 'https://my.herewallet.app';
  Object.defineProperty(window.location, 'ancestorOrigins', {
    value: [HOT_ORIGIN],
    configurable: true,
  });
  const post = vi.spyOn(window.parent, 'postMessage').mockImplementation(() => {});

  const address = wallet.getAddress();
  const [message, target] = post.mock.calls[0] ?? [];
  expect(target).toBe(HOT_ORIGIN);
  expect(message).toEqual({
    $hot: true,
    method: 'stellar:getAddress',
    request: {},
    id: expect.stringMatching(UUID),
  });
  const reply = (id: unknown, value: string, origin = HOT_ORIGIN) => {
    const data = { id, success: true, payload: { address: value } };
    window.dispatchEvent(new MessageEvent('message', { data, origin }));
  };
  reply('another', 'GWRONG');
  reply(message.id, 'GWRONG', 'https://evil.example');
  reply(message.id, 'GABC');

  expect(await address).toEqual({ address: 'GABC' });
  Reflect.deleteProperty(window.location, 'ancestorOrigins');
});
