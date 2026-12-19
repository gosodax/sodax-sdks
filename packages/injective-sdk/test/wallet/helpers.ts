import { vi } from 'vitest';
import type { ServiceType } from '@protobuf-ts/runtime-rpc';
import { BaseGrpcConsumer } from '../../src/sdk-ts/client/base/BaseGrpcConsumer.js';
import { PrivateKey } from '../../src/sdk-ts/core/accounts/PrivateKey.js';
import { SignDoc } from '../../src/proto/core/cosmos/tx/v1beta1/tx_pb.js';
import { uint8ArrayToBase64 } from '../../src/sdk-ts/utils/encoding.js';

export const KEPLR_PRIVATE_KEY = PrivateKey.fromPrivateKey(
  '0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d',
);

type Listener = (...args: never[]) => void;

/** A minimal EIP-1193 provider whose `request` is a mock and whose listeners are recorded. */
export const createEvmProvider = (
  flags: Record<string, boolean>,
  request: (method: string, params: unknown) => unknown,
) => {
  const listeners = new Map<string, Listener>();
  return {
    ...flags,
    listeners,
    request: vi.fn(async ({ method, params }: { method: string; params?: unknown }) => request(method, params)),
    on: (event: string, listener: Listener) => listeners.set(event, listener),
    removeListener: (event: string) => listeners.delete(event),
  };
};

/** A Keplr-compatible extension signing DIRECT sign docs with {@link KEPLR_PRIVATE_KEY}. */
export const createCosmosWallet = ({ isNanoLedger = false } = {}) => {
  const pubKey = KEPLR_PRIVATE_KEY.toPublicKey().toBase64();
  const sign: Record<string, unknown> = { preferNoSetFee: true };
  const address = KEPLR_PRIVATE_KEY.toBech32();

  return {
    address,
    pubKey,
    defaultOptions: { sign },
    enable: vi.fn(async () => {}),
    getKey: vi.fn(async () => ({
      name: 'test',
      algo: 'ethsecp256k1',
      isNanoLedger,
      pubKey: Buffer.from(pubKey, 'base64'),
      address: new Uint8Array(20),
      bech32Address: address,
    })),
    signArbitrary: vi.fn(async (_chainId: string, signer: string, data: string | Uint8Array) => ({
      signature: `signed:${signer}:${String(data)}`,
    })),
    getOfflineSigner: (_chainId: string) => ({
      getAccounts: async () => [{ address }],
      signDirect: vi.fn(async (_signer: string, signDoc: SignDoc) => ({
        signed: signDoc,
        signature: {
          pub_key: { type: '/injective.crypto.v1beta1.ethsecp256k1.PubKey', value: pubKey },
          signature: uint8ArrayToBase64(KEPLR_PRIVATE_KEY.sign(SignDoc.toBinary(signDoc))),
        },
      })),
    }),
  };
};

/** Installs `globals` on a fresh `window` (an `EventTarget`), answering EIP-6963 requests with `announce`. */
export const installWindow = (
  globals: Record<string, unknown>,
  announce: { rdns: string; name: string; provider: unknown }[] = [],
) => {
  const target = new EventTarget();
  target.addEventListener('eip6963:requestProvider', () => {
    for (const { rdns, name, provider } of announce) {
      target.dispatchEvent(
        new CustomEvent('eip6963:announceProvider', {
          detail: { info: { rdns, name, uuid: rdns, icon: '' }, provider },
        }),
      );
    }
  });
  vi.stubGlobal('window', Object.assign(target, globals));
  return target;
};

export interface GrpcCall {
  service: string;
  method: string;
  input: unknown;
}

/** Replaces every gRPC call with `respond`, keyed by `<service>/<method>`; returns the recorded calls. */
export const stubGrpc = (respond: Record<string, (input: unknown) => unknown>): GrpcCall[] => {
  const calls: GrpcCall[] = [];
  const original: unknown = Reflect.get(BaseGrpcConsumer.prototype, 'executeGrpcCall');

  Reflect.set(
    BaseGrpcConsumer.prototype,
    'executeGrpcCall',
    async (service: ServiceType, method: string, input: unknown) => {
      calls.push({ service: service.typeName, method, input });
      const handler = respond[`${service.typeName}/${method}`];
      if (!handler) {
        throw new Error(`Unexpected gRPC call ${service.typeName}/${method}`);
      }
      return handler(input);
    },
  );
  stubs.push(() => Reflect.set(BaseGrpcConsumer.prototype, 'executeGrpcCall', original));

  return calls;
};

const stubs: (() => void)[] = [];

export const restoreGrpc = () => {
  for (const restore of stubs.splice(0)) {
    restore();
  }
};
