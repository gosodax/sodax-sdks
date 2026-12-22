import { sha1 } from '@noble/hashes/legacy.js';
import { randomBytes } from '@noble/hashes/utils.js';
import { base58, base64, hex } from '@scure/base';

const PROXY_URL = 'https://h4n.app';
const TELEGRAM_APP_URL = 'https://t.me/herewalletbot/app';
const WIDGET_URL = 'https://hot-labs.org/hot-widget/index.html';
const WIDGET_ORIGIN = new URL(WIDGET_URL).origin;
const POLL_INTERVAL_MS = 3000;

/** The pages that embed an app inside HOT Wallet and answer its requests through `postMessage`. */
const HOT_WALLET_ORIGINS = [
  'http://localhost:1234',
  'https://my.herewallet.app',
  'https://tgapp-dev.herewallet.app',
  'https://tgapp.herewallet.app',
  'https://beta.herewallet.app',
];

type HotResponse = { success: boolean; payload: unknown };
type HotExtension = { request(method: string, request: object): Promise<unknown> };
type TelegramApp = { openTelegramLink(url: string): void };

const property = (value: unknown, key: string): unknown =>
  typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined;

const isExtension = (value: unknown): value is HotExtension => typeof property(value, 'request') === 'function';
const isTelegramApp = (value: unknown): value is TelegramApp =>
  typeof property(value, 'openTelegramLink') === 'function';
const isHotResponse = (value: unknown): value is HotResponse => typeof property(value, 'success') === 'boolean';

/** HOT Wallet declined or failed the request; `payload` is its reason. */
export class RequestFailed extends Error {
  override readonly name = 'RequestFailed';
  readonly payload: unknown;

  constructor(payload: unknown) {
    super(typeof payload === 'string' ? payload : 'HOT Wallet request failed');
    this.payload = payload;
  }
}

/** Unlike `crypto.randomUUID`, also works on pages served over plain HTTP. */
function uuid(): string {
  const bytes = randomBytes(16);
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  return hex.encode(bytes).replace(/^(.{8})(.{4})(.{4})(.{4})/, '$1-$2-$3-$4-');
}

/** HOT Wallet finds a request on the proxy by this hash of its encoded body. */
export const requestIdOf = (query: string): string =>
  base64
    .encode(sha1(new TextEncoder().encode(query)))
    .replaceAll('/', '_')
    .slice(0, 13);

function requestFromParent(parentOrigin: string, method: string, request: object): Promise<unknown> {
  const id = uuid();
  return new Promise((resolve, reject) => {
    const onMessage = (event: MessageEvent<unknown>) => {
      if (event.origin !== parentOrigin) return;
      const { data } = event;
      if (!isHotResponse(data) || property(data, 'id') !== id) return;
      window.removeEventListener('message', onMessage);
      if (data.success) resolve(data.payload);
      else reject(new RequestFailed(data.payload));
    };
    window.addEventListener('message', onMessage);
    window.parent.postMessage({ $hot: true, method, request, id }, parentOrigin);
  });
}

async function postRequest(method: string, request: object): Promise<string> {
  const body = { inside: false, origin: location.href, $hot: true, method, request, id: uuid(), _id: uuid() };
  const query = base58.encode(new TextEncoder().encode(JSON.stringify(body)));
  const requestId = requestIdOf(query);
  const response = await fetch(`${PROXY_URL}/${requestId}/request`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ data: query }),
  });
  if (!response.ok) throw new Error(await response.text());
  return requestId;
}

/** The wallet's answer, or undefined while the user has not answered yet. */
async function readResponse(requestId: string): Promise<HotResponse | undefined> {
  try {
    const response = await fetch(`${PROXY_URL}/${requestId}/response`, {
      headers: { 'content-type': 'application/json' },
    });
    if (!response.ok) return undefined;
    const answer: unknown = JSON.parse(String(property(await response.json(), 'data')));
    return isHotResponse(answer) ? answer : undefined;
  } catch {
    return undefined;
  }
}

/** Shows the widget with the QR code over the page. Returns a function that removes it. */
function openWidget(url: string): () => void {
  const overlay = document.createElement('div');
  overlay.style.cssText =
    'position:fixed;inset:0;z-index:2147483647;display:flex;justify-content:center;align-items:center;' +
    'background:rgba(0,0,0,.1);backdrop-filter:blur(24px)';
  const iframe = document.createElement('iframe');
  iframe.src = url;
  iframe.allow = 'usb';
  iframe.style.cssText = 'width:375px;height:560px;border:1px solid #2c3034;border-radius:16px;background:#1d1f20';
  overlay.append(iframe);

  const onMessage = (event: MessageEvent<unknown>) => {
    if (event.origin !== WIDGET_ORIGIN) return;
    if (event.source === iframe.contentWindow && event.data === 'hot-close') close();
  };
  const close = () => {
    window.removeEventListener('message', onMessage);
    overlay.remove();
  };
  window.addEventListener('message', onMessage);
  overlay.addEventListener('click', close);
  document.body.append(overlay);
  return close;
}

let closeWidget: (() => void) | undefined;

function openHotWallet(requestId: string): void {
  const query = `hotconnect-${base58.encode(new TextEncoder().encode(requestId))}`;
  const telegram = property(property(window, 'Telegram'), 'WebApp');
  if (isTelegramApp(telegram)) {
    telegram.openTelegramLink(`${TELEGRAM_APP_URL}?startapp=${query}`);
    return;
  }
  closeWidget?.();
  closeWidget = openWidget(`${WIDGET_URL}?${query}`);
}

/** Asks HOT Wallet through its extension, the HOT app around this page, or Telegram and a QR code. */
export async function requestHotWallet(method: string, request: object): Promise<unknown> {
  const extension = property(window, 'hotExtension');
  if (isExtension(extension)) return extension.request(method, request);
  // Firefox has no `ancestorOrigins`
  const parentOrigin = window.location.ancestorOrigins?.[0] ?? '';
  if (HOT_WALLET_ORIGINS.includes(parentOrigin)) return requestFromParent(parentOrigin, method, request);

  const requestId = await postRequest(method, request);
  openHotWallet(requestId);
  for (;;) {
    await new Promise(resolve => setTimeout(resolve, POLL_INTERVAL_MS));
    const answer = await readResponse(requestId);
    if (!answer) continue;
    closeWidget?.();
    if (!answer.success) throw new RequestFailed(answer.payload);
    return answer.payload;
  }
}
