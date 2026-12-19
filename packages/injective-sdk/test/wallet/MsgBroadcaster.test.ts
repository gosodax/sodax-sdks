import { secp256k1 } from '@noble/curves/secp256k1';
import { keccak_256 } from '@noble/hashes/sha3';
import { getAddress } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GeneralException, TransactionException, WalletException } from '../../src/exceptions/index.js';
import { getNetworkEndpoints } from '../../src/networks/index.js';
import { EthAccount } from '../../src/proto/core/injective/types/v1beta1/account_pb.js';
import { AuthInfo, SignDoc, TxRaw } from '../../src/proto/core/cosmos/tx/v1beta1/tx_pb.js';
import { PubKey } from '../../src/proto/core/cosmos/crypto/secp256k1/keys_pb.js';
import {
  BroadcastCosmosTxRequest,
  BroadcastTxRequest,
  PrepareTxRequest,
} from '../../src/proto/indexer/injective_exchange_rpc_pb.js';
import { SimulateRequest } from '../../src/proto/core/cosmos/tx/v1beta1/service_pb.js';
import type { MessageType } from '@protobuf-ts/runtime';
import { MsgExecuteContractCompat, Network, getInjectiveAddress } from '../../src/index.js';
import { PrivateKey } from '../../src/sdk-ts/core/accounts/PrivateKey.js';
import { base64ToUint8Array, uint8ArrayToHex } from '../../src/sdk-ts/utils/encoding.js';
import { MsgBroadcaster, Wallet, WalletStrategy } from '../../src/wallet.js';
import {
  type GrpcCall,
  KEPLR_PRIVATE_KEY,
  createCosmosWallet,
  createEvmProvider,
  installWindow,
  restoreGrpc,
  stubGrpc,
} from './helpers.js';

const EXCHANGE_RPC = 'injective_exchange_rpc.InjectiveExchangeRPC';
const CONTRACT = 'inj1xs53lc8kfm5mjqmcl7jqlwrvl2wjmqp0t36pwx';
const LATEST_HEIGHT = 1000n;
const TX_HASH = 'ABCDEF';
const FEE_PAYER_KEY = PrivateKey.fromPrivateKey('0x8b3a350cf5c34c9194ca85829a2df0ec3153be0318b5e2d3348e872092edffba');
const FEE_PAYER = FEE_PAYER_KEY.toBech32();
const evmAccount = privateKeyToAccount('0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80');
const EVM_INJ_ADDRESS = getInjectiveAddress(evmAccount.address);

const typedData = {
  types: {
    EIP712Domain: [
      { name: 'name', type: 'string' },
      { name: 'chainId', type: 'uint256' },
    ],
    Tx: [
      { name: 'memo', type: 'string' },
      { name: 'msgs', type: 'string' },
    ],
  },
  primaryType: 'Tx',
  domain: { name: 'Injective Web3', chainId: '0x1' },
  message: { memo: 'memo', msgs: '[...]' },
} as const;
/** The same typed data with a numeric chain id, as viem types it; the EIP-712 digest is identical. */
const typedDataToSign = { ...typedData, domain: { ...typedData.domain, chainId: 1n } };

const createMsg = (sender: string) =>
  MsgExecuteContractCompat.fromJSON({
    contractAddress: CONTRACT,
    sender,
    msg: { transfer: { amount: '10' } },
    funds: [{ denom: 'inj', amount: '5' }],
  });

const ethAccountResponse = (address: string, accountNumber: bigint, sequence: bigint) => ({
  account: {
    typeUrl: '/injective.types.v1beta1.EthAccount',
    value: EthAccount.toBinary(EthAccount.create({ baseAccount: { address, accountNumber, sequence } })),
  },
});

const commonResponses = {
  'cosmos.base.tendermint.v1beta1.Service/GetLatestBlock': () => ({ sdkBlock: { header: { height: LATEST_HEIGHT } } }),
  'cosmos.tx.v1beta1.Service/GetTx': () => ({
    txResponse: { code: 0, txhash: TX_HASH, height: 1001n, gasWanted: 2n, gasUsed: 1n, rawLog: '', codespace: '' },
  }),
};

const findInput = <T extends object>(calls: GrpcCall[], method: string, type: MessageType<T>): T => {
  const input = calls.find(call => call.method === method)?.input;
  if (!type.is(input)) {
    throw new Error(`No ${method} call`);
  }
  return input;
};

const decodeMsgs = (msgs: Uint8Array[]) => msgs.map(msg => JSON.parse(new TextDecoder().decode(msg)));

describe('MsgBroadcaster.broadcastWithFeeDelegation', () => {
  afterEach(() => {
    restoreGrpc();
    vi.unstubAllGlobals();
  });

  const createBroadcaster = async (wallet: Wallet, options: { simulateTx?: boolean } = {}) => {
    const walletStrategy = new WalletStrategy({
      chainId: 'injective-1',
      strategies: {},
      evmOptions: { evmChainId: 1, rpcUrl: 'https://eth.example' },
    });
    await walletStrategy.setWallet(wallet);
    return new MsgBroadcaster({
      walletStrategy,
      network: Network.Mainnet,
      endpoints: getNetworkEndpoints(Network.Mainnet),
      ...options,
    });
  };

  describe('EIP-712 path (MetaMask)', () => {
    const installMetamask = (chainId = '0x1') => {
      const metamask = createEvmProvider({ isMetaMask: true }, method => {
        if (method === 'eth_chainId') {
          return chainId;
        }
        if (method === 'eth_signTypedData_v4') {
          return evmAccount.signTypedData(typedDataToSign);
        }
        throw new Error(`unexpected ${method}`);
      });
      installWindow({ ethereum: metamask }, [{ rdns: 'io.metamask', name: 'MetaMask', provider: metamask }]);
      return metamask;
    };

    const stubGateway = () =>
      stubGrpc({
        ...commonResponses,
        [`${EXCHANGE_RPC}/PrepareTx`]: () => ({
          data: JSON.stringify(typedData),
          sequence: 3n,
          signMode: 'SIGN_MODE_EIP712_V2',
          pubKeyType: '/injective.crypto.v1beta1.ethsecp256k1.PubKey',
          feePayer: FEE_PAYER,
          feePayerSig: '0xfeepayersig',
        }),
        [`${EXCHANGE_RPC}/BroadcastTx`]: () => ({ txHash: TX_HASH }),
      });

    it('prepares through the gateway, signs EIP-712 with the wallet and broadcasts the signature', async () => {
      const metamask = installMetamask();
      const calls = stubGateway();
      const broadcaster = await createBroadcaster(Wallet.Metamask);
      const msg = createMsg(EVM_INJ_ADDRESS);

      const tx = await broadcaster.broadcastWithFeeDelegation({
        msgs: msg,
        injectiveAddress: EVM_INJ_ADDRESS,
        memo: 'memo',
      });

      expect(tx.txHash).toBe(TX_HASH);
      expect(calls.map(call => call.method)).toEqual(['GetLatestBlock', 'PrepareTx', 'BroadcastTx', 'GetTx']);

      const prepare = findInput(calls, 'PrepareTx', PrepareTxRequest);
      expect(decodeMsgs(prepare.msgs)).toEqual([msg.toWeb3()]);
      expect(prepare.chainId).toBe(1n);
      expect(prepare.signerAddress).toBe(evmAccount.address.toLowerCase());
      expect(prepare.memo).toBe('memo');
      expect(prepare.timeoutHeight).toBe(LATEST_HEIGHT + 60n);
      expect(prepare.eip712Wrapper).toBe('v2');
      expect(prepare.fee?.price).toEqual([{ denom: 'inj', amount: '160000000' }]);
      expect(prepare.fee?.gas).toBe(0n);

      expect(metamask.request).toHaveBeenCalledWith({
        method: 'eth_signTypedData_v4',
        params: [getAddress(evmAccount.address), JSON.stringify(typedData)],
      });

      const broadcast = findInput(calls, 'BroadcastTx', BroadcastTxRequest);
      const compressedPubKey = `0x${uint8ArrayToHex(
        secp256k1.ProjectivePoint.fromHex(evmAccount.publicKey.slice(2)).toRawBytes(true),
      )}`;
      expect(broadcast.signature).toBe(await evmAccount.signTypedData(typedDataToSign));
      expect(broadcast.pubKey).toEqual({
        type: '/injective.crypto.v1beta1.ethsecp256k1.PubKey',
        key: compressedPubKey,
      });
      expect(broadcast.chainId).toBe(1n);
      expect(broadcast.mode).toBe('sync');
      expect(broadcast.feePayer).toBe(FEE_PAYER);
      expect(broadcast.feePayerSig).toBe('0xfeepayersig');
      expect(broadcast.signMode).toBe('');
      expect(decodeMsgs(broadcast.msgs)).toEqual([msg.toWeb3()]);
      expect(JSON.parse(new TextDecoder().decode(broadcast.tx))).toEqual({ memo: 'memo', msgs: null });
    });

    it('sends the message-based gas limit when simulation is off', async () => {
      installMetamask();
      const calls = stubGateway();
      const broadcaster = await createBroadcaster(Wallet.Metamask, { simulateTx: false });

      await broadcaster.broadcastWithFeeDelegation({
        msgs: [createMsg(EVM_INJ_ADDRESS)],
        injectiveAddress: EVM_INJ_ADDRESS,
      });

      expect(findInput(calls, 'PrepareTx', PrepareTxRequest).fee?.gas).toBe(1_200_000n);
    });

    it('refuses a wallet on another EVM network', async () => {
      installMetamask('0x89');
      const calls = stubGateway();
      const broadcaster = await createBroadcaster(Wallet.Metamask);

      const result = broadcaster.broadcastWithFeeDelegation({
        msgs: createMsg(EVM_INJ_ADDRESS),
        injectiveAddress: EVM_INJ_ADDRESS,
      });

      await expect(result).rejects.toThrow('Your selected network is incorrect');
      await expect(result).rejects.toBeInstanceOf(WalletException);
      expect(calls).toEqual([]);
    });
  });

  describe('DIRECT sign path (Keplr / Leap)', () => {
    const stubChain = (overrides: Record<string, (input: unknown) => unknown> = {}) =>
      stubGrpc({
        ...commonResponses,
        [`${EXCHANGE_RPC}/GetFeePayer`]: () => ({
          feePayer: FEE_PAYER,
          feePayerPubKey: {
            type: '/injective.crypto.v1beta1.ethsecp256k1.PubKey',
            key: `0x${uint8ArrayToHex(base64ToUint8Array(FEE_PAYER_KEY.toPublicKey().toBase64()))}`,
          },
        }),
        'cosmos.auth.v1beta1.Query/Account': input => {
          const address = typeof input === 'object' && input !== null ? Reflect.get(input, 'address') : undefined;
          return address === FEE_PAYER ? ethAccountResponse(address, 9n, 41n) : ethAccountResponse(address, 5n, 7n);
        },
        'cosmos.tx.v1beta1.Service/Simulate': () => ({ gasInfo: { gasWanted: 0n, gasUsed: 100_000n } }),
        [`${EXCHANGE_RPC}/BroadcastCosmosTx`]: () => ({ txHash: TX_HASH }),
        ...overrides,
      });

    it.each([
      Wallet.Keplr,
      Wallet.Leap,
    ])('%s signs with the fee payer as second signer and the gateway broadcasts its signature', async wallet => {
      const cosmosWallet = createCosmosWallet();
      installWindow({ [wallet]: cosmosWallet });
      const calls = stubChain();
      const broadcaster = await createBroadcaster(wallet);
      const msg = createMsg(cosmosWallet.address);

      const tx = await broadcaster.broadcastWithFeeDelegation({
        msgs: msg,
        injectiveAddress: cosmosWallet.address,
        memo: 'memo',
      });

      expect(tx.txHash).toBe(TX_HASH);

      const simulated = TxRaw.fromBinary(findInput(calls, 'Simulate', SimulateRequest).txBytes);
      expect(simulated.signatures).toEqual([new Uint8Array(0), new Uint8Array(0)]);

      const broadcast = findInput(calls, 'BroadcastCosmosTx', BroadcastCosmosTxRequest);
      const txRaw = TxRaw.fromBinary(broadcast.tx);
      const authInfo = AuthInfo.fromBinary(txRaw.authInfoBytes);
      const signerKeys = authInfo.signerInfos.map(info =>
        info.publicKey ? PubKey.fromBinary(info.publicKey.value).key : undefined,
      );

      expect(txRaw.signatures).toEqual([]);
      expect(signerKeys).toEqual([
        base64ToUint8Array(cosmosWallet.pubKey),
        base64ToUint8Array(FEE_PAYER_KEY.toPublicKey().toBase64()),
      ]);
      expect(authInfo.signerInfos.map(info => info.sequence)).toEqual([7n, 41n]);
      expect(authInfo.fee?.payer).toBe(FEE_PAYER);
      expect(authInfo.fee?.gasLimit).toBe(120_000n);
      expect(authInfo.fee?.amount).toEqual([{ denom: 'inj', amount: (120_000n * 160_000_000n).toString() }]);
      expect(broadcast.senderAddress).toBe(cosmosWallet.address);
      expect(broadcast.pubKey).toEqual({
        type: '/injective.crypto.v1beta1.ethsecp256k1.PubKey',
        key: `0x${uint8ArrayToHex(base64ToUint8Array(cosmosWallet.pubKey))}`,
      });

      const signBytes = SignDoc.toBinary(
        SignDoc.create({
          bodyBytes: txRaw.bodyBytes,
          authInfoBytes: txRaw.authInfoBytes,
          chainId: 'injective-1',
          accountNumber: 5n,
        }),
      );
      expect(broadcast.signature).toBe(`0x${uint8ArrayToHex(KEPLR_PRIVATE_KEY.sign(signBytes))}`);
      expect(
        secp256k1.verify(
          KEPLR_PRIVATE_KEY.sign(signBytes),
          keccak_256(signBytes),
          base64ToUint8Array(cosmosWallet.pubKey),
        ),
      ).toBe(true);
      expect(cosmosWallet.defaultOptions.sign).toEqual(
        wallet === Wallet.Keplr ? { preferNoSetFee: true, disableBalanceCheck: false } : { preferNoSetFee: true },
      );
    });

    it('refuses Keplr connected through a Ledger', async () => {
      installWindow({ keplr: createCosmosWallet({ isNanoLedger: true }) });
      const calls = stubChain();
      const broadcaster = await createBroadcaster(Wallet.Keplr);

      await expect(
        broadcaster.broadcastWithFeeDelegation({
          msgs: createMsg(KEPLR_PRIVATE_KEY.toBech32()),
          injectiveAddress: KEPLR_PRIVATE_KEY.toBech32(),
        }),
      ).rejects.toThrow('Keplr + Ledger is not available with fee delegation');
      expect(calls).toEqual([]);
    });

    it('surfaces a failed transaction as a TransactionException', async () => {
      const cosmosWallet = createCosmosWallet();
      installWindow({ keplr: cosmosWallet });
      stubChain({
        'cosmos.tx.v1beta1.Service/GetTx': () => ({
          txResponse: { code: 5, txhash: TX_HASH, rawLog: 'insufficient funds', codespace: 'sdk', height: 1n },
        }),
      });
      const broadcaster = await createBroadcaster(Wallet.Keplr);
      const onFail = vi.fn();
      broadcaster.walletStrategy.on('transaction-fail', onFail);

      const result = broadcaster.broadcastWithFeeDelegation({
        msgs: createMsg(cosmosWallet.address),
        injectiveAddress: cosmosWallet.address,
      });

      await expect(result).rejects.toBeInstanceOf(TransactionException);
      await expect(result).rejects.toMatchObject({ contextModule: 'sdk', contextCode: 5 });
      expect(onFail).toHaveBeenCalledOnce();
    });
  });

  it('refuses OFAC-listed signers before touching the wallet or the network', async () => {
    installWindow({ keplr: createCosmosWallet() });
    const calls = stubGrpc({});
    const broadcaster = await createBroadcaster(Wallet.Keplr);
    const sanctioned = getInjectiveAddress('0x0330070fd38ec3bb94f58fa55d40368271e9e54a');

    const result = broadcaster.broadcastWithFeeDelegation({
      msgs: createMsg(sanctioned),
      injectiveAddress: sanctioned,
    });

    await expect(result).rejects.toBeInstanceOf(GeneralException);
    expect(calls).toEqual([]);
  });
});
