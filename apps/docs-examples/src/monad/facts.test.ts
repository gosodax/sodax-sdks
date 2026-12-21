import {
  baseChainInfo,
  ChainKeys,
  encodeRecipient,
  getIntentRelayChainId,
  type Intent,
  Sodax,
  type XToken,
} from '@sodax/sdk';
import { EvmWalletProvider } from '@sodax/wallet-sdk-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The Monad guide states these in prose; a change here means the guide needs one too.
const sodax = new Sodax();
const bySymbol = (tokens: readonly XToken[], symbol: string): XToken => {
  const token = tokens.find(t => t.symbol === symbol);
  if (!token) throw new Error(`${symbol} missing`);
  return token;
};
const mon = bySymbol(sodax.swaps.getSupportedSwapTokensByChainId(ChainKeys.MONAD_MAINNET), 'MON');
const usdcBase = bySymbol(sodax.swaps.getSupportedSwapTokensByChainId(ChainKeys.BASE_MAINNET), 'USDC');
const user = '0x1468d3529032106291433B7e9e3026dF1Ff78F31';

const swapParams = {
  inputToken: mon.address,
  outputToken: usdcBase.address,
  inputAmount: 10n ** 18n,
  minOutputAmount: 1_000_000n,
  deadline: 1_900_000_000n,
  allowPartialFill: false,
  srcChainKey: ChainKeys.MONAD_MAINNET,
  dstChainKey: ChainKeys.BASE_MAINNET,
  srcAddress: user,
  dstAddress: user,
  solver: '0x0000000000000000000000000000000000000000',
  data: '0x',
} as const;

describe('Monad guide facts', () => {
  // Every claim below is decided before anything reaches the network.
  beforeEach(() => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('no network in tests'));
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('is an EVM network with chain ID 143', () => {
    expect(baseChainInfo[ChainKeys.MONAD_MAINNET].type).toBe('EVM');
    expect(baseChainInfo[ChainKeys.MONAD_MAINNET].chainId).toBe(143);
  });

  it('lists native MON at the zero address', () => {
    expect(mon.address).toBe('0x0000000000000000000000000000000000000000');
  });

  it('lists no native MON in the money market', () => {
    const mmTokens = sodax.moneyMarket.getSupportedTokensByChainId(ChainKeys.MONAD_MAINNET);
    expect(mmTokens.some(t => t.address === mon.address)).toBe(false);
  });

  it('needs no approval to swap from Monad', async () => {
    const allowance = await sodax.swaps.isAllowanceValid({ params: swapParams, raw: true });
    expect(allowance).toEqual({ ok: true, value: true });
  });

  it('needs no approval to supply from Monad', async () => {
    const usdc = bySymbol(sodax.moneyMarket.getSupportedTokensByChainId(ChainKeys.MONAD_MAINNET), 'USDC');
    const allowance = await sodax.moneyMarket.isAllowanceValid({
      params: {
        srcChainKey: ChainKeys.MONAD_MAINNET,
        srcAddress: user,
        token: usdc.address,
        amount: 1_000_000n,
        action: 'supply',
      },
    });
    expect(allowance).toEqual({ ok: true, value: true });
  });

  it('refuses allowPartialFill on a swap from Monad', async () => {
    const created = await sodax.swaps.createIntent({ params: { ...swapParams, allowPartialFill: true }, raw: true });
    expect(created.ok).toBe(false);
    if (!created.ok) {
      expect(created.error.code).toBe('VALIDATION_FAILED');
      expect(created.error.context?.field).toBe('allowPartialFill');
    }
  });

  it('refuses a swap from Monad without a deadline', async () => {
    const created = await sodax.swaps.createIntent({ params: { ...swapParams, deadline: 0n }, raw: true });
    expect(created.ok).toBe(false);
    if (!created.ok) {
      expect(created.error.code).toBe('VALIDATION_FAILED');
      expect(created.error.context?.field).toBe('deadline');
    }
  });

  it('cannot cancel an intent from Monad', async () => {
    const intent: Intent = {
      intentId: 1n,
      creator: user,
      // The cancel is refused on the source chain alone, so the token fields are placeholders.
      inputToken: '0x0000000000000000000000000000000000000000',
      outputToken: '0x0000000000000000000000000000000000000000',
      inputAmount: 10n ** 18n,
      minOutputAmount: 1_000_000n,
      deadline: 1_900_000_000n,
      allowPartialFill: false,
      srcChain: getIntentRelayChainId(ChainKeys.MONAD_MAINNET),
      dstChain: getIntentRelayChainId(ChainKeys.BASE_MAINNET),
      srcAddress: user,
      dstAddress: user,
      solver: '0x0000000000000000000000000000000000000000',
      data: '0x',
    };
    const cancelled = await sodax.swaps.createCancelIntent({
      params: { srcChainKey: ChainKeys.MONAD_MAINNET, intent, srcAddress: user },
      raw: true,
    });
    expect(cancelled.ok).toBe(false);
    if (!cancelled.ok) expect(String(cancelled.error)).toMatch(/MPC-relay source chain/);
  });

  it('refuses a limit order from Monad', async () => {
    const { deadline: _deadline, ...limitParams } = swapParams;
    const created = await sodax.swaps.createLimitOrderIntent({ params: limitParams, raw: true });
    expect(created.ok).toBe(false);
    if (!created.ok) expect(String(created.error)).toMatch(/needs a deadline/);
  });

  it('refuses a swap into Monad whose recipient fails its checksum, before anything is signed', async () => {
    const created = await sodax.swaps.createIntent({
      params: {
        ...swapParams,
        inputToken: usdcBase.address,
        outputToken: mon.address,
        inputAmount: 1_000_000n,
        minOutputAmount: 10n ** 17n,
        srcChainKey: ChainKeys.BASE_MAINNET,
        dstChainKey: ChainKeys.MONAD_MAINNET,
        dstAddress: `${user.slice(0, -1)}2`,
      },
      raw: true,
    });
    expect(created.ok).toBe(false);
    if (!created.ok) expect(String(created.error.cause ?? created.error)).toMatch(/invalid EVM recipient/);
  });

  it('pays out to Monad only at an EIP-55 checksummed or all-lowercase address', () => {
    expect(() => encodeRecipient(ChainKeys.MONAD_MAINNET, user)).not.toThrow();
    expect(() => encodeRecipient(ChainKeys.MONAD_MAINNET, user.toLowerCase())).not.toThrow();
    const badChecksum = `${user.slice(0, -1)}2`;
    expect(() => encodeRecipient(ChainKeys.MONAD_MAINNET, badChecksum)).toThrow(/invalid EVM recipient/);
  });
});

describe('Monad deposit guards', () => {
  // The relay and the Monad RPC are mocked; the wallet is a private-key provider, so nothing leaves the test.
  const hubWallet = `0x${'11'.repeat(20)}` as const;
  const privateKey = `0x${'11'.repeat(32)}` as const;
  const rpcUrl = 'https://monad-rpc.test.invalid';
  const nativeMon = '0x0000000000000000000000000000000000000000'; // MON's SDK address, asserted above
  let rpcMethods: string[] = [];

  /** Serves the relay's deposit address and answers `eth_chainId` with the network the wallet is on. */
  function mockNetwork(walletChainId: number): void {
    rpcMethods = [];
    const json = (body: unknown) =>
      new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url.endsWith('/deposit-address')) {
        return json({
          depositMethod: 'address',
          depositAddress: `0x${'22'.repeat(20)}`,
          hubWallet,
          payloadHash: `0x${'33'.repeat(32)}`,
          path: 'p',
        });
      }
      if (new URL(url).origin === new URL(rpcUrl).origin) {
        const request: { id: number; method: string } = JSON.parse(String(init?.body));
        rpcMethods.push(request.method);
        if (request.method === 'eth_chainId') {
          return json({ jsonrpc: '2.0', id: request.id, result: `0x${walletChainId.toString(16)}` });
        }
        return json({ jsonrpc: '2.0', id: request.id, error: { code: -32601, message: 'not mocked' } });
      }
      throw new Error(`unexpected request ${url}`);
    });
  }

  async function depositFrom(walletProvider: EvmWalletProvider, to: `0x${string}`) {
    return sodax.spoke.monad.deposit({
      srcChainKey: ChainKeys.MONAD_MAINNET,
      srcAddress: await walletProvider.getWalletAddress(),
      to,
      token: nativeMon,
      amount: 10n ** 18n,
      data: '0x',
      walletProvider,
    });
  }

  afterEach(() => vi.restoreAllMocks());

  it("refuses a deposit address the relay did not derive for the user's hub wallet, before the wallet is asked", async () => {
    mockNetwork(143);
    const walletProvider = new EvmWalletProvider({ privateKey, chainId: ChainKeys.MONAD_MAINNET, rpcUrl });
    const send = vi.spyOn(walletProvider, 'sendTransaction');

    await expect(depositFrom(walletProvider, `0x${'99'.repeat(20)}`)).rejects.toThrow(/relay derives hub wallet/);
    expect(send).not.toHaveBeenCalled();
  });

  it('pins the deposit to chain ID 143, so a wallet on another network refuses it before broadcasting', async () => {
    mockNetwork(8453);
    const walletProvider = new EvmWalletProvider({ privateKey, chainId: ChainKeys.MONAD_MAINNET, rpcUrl });
    const send = vi.spyOn(walletProvider, 'sendTransaction');

    await expect(depositFrom(walletProvider, hubWallet)).rejects.toThrow(/connected to chain 8453 but the transaction targets chain 143/);
    expect(send).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ expectedChainId: 143 }));
    expect(rpcMethods).not.toContain('eth_sendRawTransaction');
  });
});
