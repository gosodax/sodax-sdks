import {
  ChainKeys,
  computePayloadHash,
  type CreateIntentParams,
  getMpcPayoutMinimum,
  isMpcRelayChainKeyType,
  type IXrpWalletProvider,
  Sodax,
  spokeChainConfig,
  type SpokeChainKey,
  xrpSupportedTokens,
} from '@sodax/sdk';
import { type GemWalletLike, XrpWalletProvider } from '@sodax/wallet-sdk-core';
import { afterEach, describe, expect, it, vi } from 'vitest';

// The XRP Ledger guide states these in prose; a change here means the pages need one too.
const ed25519Entropy = '11'.repeat(16);
const secp256k1Seed = 'snoPBrXtMeMyMHUVTgbuqAfg1SUTb'; // the publicly known genesis seed
const evmAddress = '0x0000000000000000000000000000000000000001';

const depositParams = (srcAddress: string) => ({
  srcChainKey: ChainKeys.XRP_MAINNET,
  srcAddress,
  to: evmAddress,
  token: xrpSupportedTokens.XRP.address,
  amount: 1_000_000n,
  data: '0x',
});

const usdc = (chainKey: SpokeChainKey) => {
  const token = new Sodax().swaps.getSupportedSwapTokensByChainId(chainKey).find(t => t.symbol === 'USDC');
  if (!token) throw new Error('USDC is not a supported token');
  return token.address;
};

describe('XRP Ledger guide facts', () => {
  afterEach(() => vi.restoreAllMocks());

  it('settles XRP Ledger through the MPC relay', () => {
    expect(isMpcRelayChainKeyType(ChainKeys.XRP_MAINNET)).toBe(true);
  });

  it('ships a default XRP Ledger RPC', () => {
    expect(spokeChainConfig[ChainKeys.XRP_MAINNET].rpcUrl).toMatch(/^https:/);
  });

  it('charges no release fee, so no token has a payout minimum above zero', () => {
    for (const token of Object.values(xrpSupportedTokens)) expect(getMpcPayoutMinimum(token)).toBe(0n);
  });

  it('has XRP and USDC in the money market', () => {
    const symbols = new Sodax().moneyMarket.getSupportedTokensByChainId(ChainKeys.XRP_MAINNET).map(t => t.symbol);
    expect(symbols).toEqual(expect.arrayContaining(['XRP', 'USDC']));
  });

  it('needs a trustline for every token except XRP', () => {
    const { xrp } = new Sodax().spoke;
    for (const token of Object.values(xrpSupportedTokens)) {
      expect(xrp.requiresTrustline(token.address)).toBe(token.symbol !== 'XRP');
    }
  });

  it('derives an r… address and an ED public key in private-key mode', async () => {
    const walletProvider = new XrpWalletProvider({ privateKey: ed25519Entropy });
    expect(await walletProvider.getWalletAddress()).toMatch(/^r/);
    expect(await walletProvider.getPublicKey()).toMatch(/^0xed[0-9a-f]{64}$/);
  });

  it('refuses a secp256k1 seed', () => {
    expect(() => new XrpWalletProvider({ privateKey: secp256k1Seed })).toThrow('secp256k1');
  });

  it('refuses a wallet that is not on XRP Ledger Mainnet', async () => {
    const submitTransaction = vi.fn<GemWalletLike['submitTransaction']>();
    const walletProvider = new XrpWalletProvider({
      gemWallet: {
        getAddress: async () => ({ result: { address: 'rTest' } }),
        getPublicKey: async () => ({ result: { publicKey: `ED${'11'.repeat(32)}` } }),
        signMessage: async () => undefined,
        submitTransaction,
        getNetwork: async () => ({ result: { chain: 'XRPL', network: 'Testnet' } }),
      },
    });
    await expect(
      walletProvider.signTransaction({ TransactionType: 'Payment', Account: 'rTest', Destination: 'r', Amount: '1' }),
    ).rejects.toThrow('Mainnet');
    expect(submitTransaction).not.toHaveBeenCalled();
  });

  it('refuses a deposit signed with a secp256k1 or a regular key, before any request is made', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const sodax = new Sodax();
    const walletProvider: IXrpWalletProvider = new XrpWalletProvider({ privateKey: ed25519Entropy });
    const otherAccount = await new XrpWalletProvider({ privateKey: '22'.repeat(16) }).getWalletAddress();

    // An ed25519 key that is not the account's own: what a regular key looks like.
    await expect(
      sodax.spoke.xrp.deposit({ ...depositParams(otherAccount), data: '0x', to: evmAddress, walletProvider }),
    ).rejects.toThrow('never withdraw');

    vi.spyOn(walletProvider, 'getPublicKey').mockResolvedValue(`0x02${'11'.repeat(32)}`);
    const srcAddress = await walletProvider.getWalletAddress();
    await expect(
      sodax.spoke.xrp.deposit({ ...depositParams(srcAddress), data: '0x', to: evmAddress, walletProvider }),
    ).rejects.toThrow('non-ed25519 key');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('builds one Payment that carries the relay memo and leaves Fee and Sequence to the wallet', async () => {
    const memo = computePayloadHash(evmAddress, '0x');
    const reserveAddress = spokeChainConfig[ChainKeys.XRP_MAINNET].addresses.reserve;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      Response.json({ depositMethod: 'memo', reserveAddress, memo, payloadHash: memo, hubWallet: evmAddress }),
    );
    const srcAddress = await new XrpWalletProvider({ privateKey: ed25519Entropy }).getWalletAddress();

    const raw = await new Sodax().spoke.xrp.deposit<true>({
      ...depositParams(srcAddress),
      data: '0x',
      to: evmAddress,
      raw: true,
    });
    expect(raw.transaction).toEqual({
      TransactionType: 'Payment',
      Account: srcAddress,
      Destination: reserveAddress,
      Amount: '1000000',
      Memos: [{ Memo: { MemoData: memo.slice(2).toUpperCase() } }],
    });
  });

  it('refuses a swap without a deadline from XRP Ledger, and a partial fill to or from it', async () => {
    const sodax = new Sodax();
    const walletProvider = new XrpWalletProvider({ privateKey: ed25519Entropy });
    const srcAddress = await walletProvider.getWalletAddress();
    const fromXrp: CreateIntentParams<typeof ChainKeys.XRP_MAINNET> = {
      inputToken: xrpSupportedTokens.XRP.address,
      outputToken: usdc(ChainKeys.ARBITRUM_MAINNET),
      inputAmount: 1_000_000n,
      minOutputAmount: 1n,
      deadline: 1n,
      allowPartialFill: false,
      srcChainKey: ChainKeys.XRP_MAINNET,
      dstChainKey: ChainKeys.ARBITRUM_MAINNET,
      srcAddress,
      dstAddress: evmAddress,
      solver: '0x0000000000000000000000000000000000000000',
      data: '0x',
    };
    const toXrp: CreateIntentParams<typeof ChainKeys.ARBITRUM_MAINNET> = {
      ...fromXrp,
      inputToken: usdc(ChainKeys.ARBITRUM_MAINNET),
      outputToken: xrpSupportedTokens.XRP.address,
      srcChainKey: ChainKeys.ARBITRUM_MAINNET,
      dstChainKey: ChainKeys.XRP_MAINNET,
      srcAddress: evmAddress,
      dstAddress: srcAddress,
      allowPartialFill: true,
    };

    const noDeadline = await sodax.swaps.createIntent({ params: { ...fromXrp, deadline: 0n }, raw: true });
    const partialFrom = await sodax.swaps.createIntent({ params: { ...fromXrp, allowPartialFill: true }, raw: true });
    const partialTo = await sodax.swaps.createIntent({ params: toXrp, raw: true });

    expect(noDeadline).toMatchObject({ ok: false, error: { code: 'VALIDATION_FAILED' } });
    expect(noDeadline).toMatchObject({ error: { message: expect.stringContaining('deadline') } });
    for (const refused of [partialFrom, partialTo]) {
      expect(refused).toMatchObject({ ok: false, error: { code: 'VALIDATION_FAILED' } });
      expect(refused).toMatchObject({ error: { message: expect.stringContaining('allowPartialFill') } });
    }
  });

  it('refuses to cancel an intent from XRP Ledger', async () => {
    const result = await new Sodax().swaps.createCancelIntent({
      params: {
        srcChainKey: ChainKeys.XRP_MAINNET,
        intent: {
          intentId: 1n,
          creator: evmAddress,
          inputToken: evmAddress,
          outputToken: evmAddress,
          inputAmount: 1n,
          minOutputAmount: 1n,
          deadline: 1n,
          allowPartialFill: false,
          srcChain: 66n,
          dstChain: 23n,
          srcAddress: evmAddress,
          dstAddress: evmAddress,
          solver: '0x0000000000000000000000000000000000000000',
          data: '0x',
        },
      },
      raw: true,
    });
    expect(result).toMatchObject({ ok: false, error: { message: expect.stringContaining('not supported') } });
  });
});
