import { SelectChain } from '@/components/swaps/SelectChain';
import { SelectToken } from '@/components/shared/SelectToken';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { calculateExchangeRate, formatMutationFailureMessage, formatTokenAmount } from '@/lib/utils';
import { parseUnits, formatUnits } from 'viem';
import BigNumber from 'bignumber.js';
import { ArrowDownUp, ArrowLeftRight, Loader2 } from 'lucide-react';
import React, { type SetStateAction, useEffect, useMemo, useRef, useState } from 'react';
import {
  useQuote,
  useSwapLifecycle,
  useSodaxContext,
  loadRadfiSession,
  useTradingWalletBalance,
  useBalances,
  getSupportedSolverTokens,
  getStagingSolverTokens,
  isSodaxError,
  canPayFrom,
  ACCOUNT_UPGRADE_DECLINED,
  type CreateIntentParams,
  type SolverIntentQuoteRequest,
  type GetWalletProviderType,
  type SpokeChainKey,
  type SwapLifecycleState,
  type SwapSetupReason,
  type XToken,
  type ChainType,
  ChainKeys,
} from '@sodax/dapp-kit';
import {
  getXChainType,
  useEvmSwitchChain,
  useXAccount,
  useXDisconnect,
  useWalletProvider,
} from '@sodax/wallet-sdk-react';
import type { Order, OrderSummary } from '@/components/swaps/OrderStatus';
import { DEFAULT_SELECTED_CHAIN, SolverEnv, useAppStore } from '@/zustand/useAppStore';
import { BitcoinPayerNotice } from '@/components/bitcoin/BitcoinPayerNotice';
import { BitcoinSetupPanel } from '@/components/bitcoin/BitcoinSetupPanel';
import { loadLastSelection, saveLastSelection } from '@/lib/lastSelection';
import { appendOrder } from '@/lib/orderHistory';
import { swapDeadlineSeconds } from '@/lib/swapDeadline';
import { buildOrderSummary, toStoredIntent } from '@/components/swaps/OrderStatus';
import { HOOK_LABELS, resolveAvailableHookKind, toHookRequest } from '@/lib/deliveryHooks';
import { getChainName } from '@/constants';

const SETUP_LABELS: Record<SwapSetupReason, string> = {
  stellarActivation: 'Activate Stellar Account',
  stellarFunding: 'Fund the Stellar account with XLM first',
  stellarTrustline: 'Request Trustline',
  stellarCheckFailed: 'Retry Stellar Check',
  stellarBlocked: 'The token issuer has not authorized this Stellar trustline',
  nearStorage: 'Register Storage',
  nearStorageCheckFailed: 'Retry NEAR Storage Check',
  xrpTrustline: 'Add XRPL Trustline',
  xrpFunding: 'Fund the XRPL account with XRP first',
  xrpBlocked: 'This XRPL account cannot receive this token',
  xrpCheckFailed: 'Retry XRPL Check',
  hederaAssociation: 'Associate Token on Hedera',
  hederaBlocked: 'This Hedera account cannot receive this token',
  hederaCheckFailed: 'Retry Hedera Check',
  external: 'Finish the Bitcoin setup first',
};

/** The one button's label, from the lifecycle state — the approval strategy decides the ready label. */
function primaryLabel(state: SwapLifecycleState): string {
  switch (state.kind) {
    case 'idle':
      return 'Swap';
    case 'checking':
      return 'Checking…';
    case 'needsChainSwitch':
      return 'Switch Chain';
    case 'needsSetup':
      return SETUP_LABELS[state.reason];
    case 'ready':
      if (state.approvalStrategy === 'atomic-batch') return 'Approve & Swap (1 signature)';
      return state.approvalStrategy === 'sequential' ? 'Approve, then Swap' : 'Swap';
    // Spans signing and, on the backend path, settlement — not just the wallet prompt.
    case 'submitting':
    case 'pending':
      return 'Swap in progress…';
    case 'unconfirmed':
      return 'Check the batch again';
    case 'settled':
      return 'Swap again';
    case 'failed':
      return 'Try again';
  }
}

/** States the button cannot act on: waiting, or a prerequisite only the user (or the app) can resolve. */
function isPassive(state: SwapLifecycleState): boolean {
  if (state.kind === 'needsSetup') {
    return ['stellarFunding', 'stellarBlocked', 'xrpFunding', 'xrpBlocked', 'hederaBlocked', 'external'].includes(
      state.reason,
    );
  }
  return state.kind === 'idle' || state.kind === 'checking' || state.kind === 'submitting' || state.kind === 'pending';
}

export default function SwapCard({ setOrders }: { setOrders: (value: SetStateAction<Order[]>) => void }) {
  const { sodax } = useSodaxContext();
  //chain and account states — restore last picked chain/token from localStorage, falling back to defaults
  const [src, setSrc] = useState<{ chain: SpokeChainKey; token: XToken }>(
    () =>
      loadLastSelection().src ?? {
        chain: DEFAULT_SELECTED_CHAIN,
        token: getSupportedSolverTokens(DEFAULT_SELECTED_CHAIN)[0],
      },
  );
  const [dst, setDst] = useState<{ chain: SpokeChainKey; token: XToken }>(
    () =>
      loadLastSelection().dst ?? {
        chain: ChainKeys.POLYGON_MAINNET,
        token: getSupportedSolverTokens(ChainKeys.POLYGON_MAINNET)[0],
      },
  );

  // Persist the latest chain/token picks (symbol only) so they restore on reload.
  // Skip while a chain has no solver-supported token yet (e.g. Hedera in production/dev) —
  // src.token/dst.token is undefined right after such a chain switch.
  useEffect(() => {
    if (src.token && dst.token) {
      saveLastSelection(src, dst);
    }
  }, [src, dst]);
  const sourceAccount = useXAccount({ xChainId: src.chain });
  const canPay = !sourceAccount.address || canPayFrom(src.chain, sourceAccount.address);
  const sourceWalletProvider = useWalletProvider({ xChainId: src.chain });
  const destAccount = useXAccount({ xChainId: dst.chain });
  const destWalletProvider = useWalletProvider({ xChainId: dst.chain });
  const { openWalletModal, solverEnvironment } = useAppStore();
  // Staging solver supports the production tokens PLUS the staging-only ones (getStagingSolverTokens);
  // production/dev expose only the production set. Drive the token dropdowns off the selected env tab.
  const getSolverTokens = useMemo(
    () => (solverEnvironment === SolverEnv.Staging ? getStagingSolverTokens : getSupportedSolverTokens),
    [solverEnvironment],
  );
  const [sourceAmount, setSourceAmount] = useState<string>('');
  const [intentOrderPayload, setIntentOrderPayload] = useState<CreateIntentParams | undefined>(undefined);
  // The dialog can reopen while an earlier order is still being built; only the latest build may land.
  const buildIdRef = useRef(0);
  const supportedSpokeChains = sodax.config.getSupportedSpokeChains();
  // Only chains the selected environment can actually swap. A chain listed in one environment but
  // not the other (Tron is staging-only) otherwise resolves to an undefined token.
  const swappableChains = useMemo(
    () => supportedSpokeChains.filter(chain => getSolverTokens(chain).length > 0),
    [supportedSpokeChains, getSolverTokens],
  );

  // Switching environment can strand a selection on a chain the new one cannot swap, so re-seed
  // both legs from the tokens that environment actually offers.
  useEffect(() => {
    for (const [leg, set] of [
      [src, setSrc],
      [dst, setDst],
    ] as const) {
      const tokens = getSolverTokens(leg.chain);
      const fallbackChain = swappableChains[0];
      if (tokens.length === 0 && fallbackChain) {
        const token = getSolverTokens(fallbackChain)[0];
        if (token) set({ chain: fallbackChain, token });
      } else if (tokens.length > 0 && !tokens.some(t => t.symbol === leg.token?.symbol)) {
        const token = tokens[0];
        if (token) set(prev => ({ ...prev, token }));
      }
    }
  }, [getSolverTokens, swappableChains, src, dst]);
  const [open, setOpen] = useState(false);
  // A failed setup action (activation, trustline, storage); a failed swap lands in the lifecycle state.
  const [actionError, setActionError] = useState<string | null>(null);
  const [slippage, setSlippage] = useState<string>('0.5');
  const [deliveryHookEnabled, setDeliveryHookEnabled] = useState(false);
  const [refundAddress, setRefundAddress] = useState('');
  // Demo-only: asks for twice the quote so no solver fills, to exercise cancel and refund.
  const [forceNoFill, setForceNoFill] = useState(false);
  const [isBitcoinReady, setIsBitcoinReady] = useState(false);
  const [isDestBitcoinReady, setIsDestBitcoinReady] = useState(false);
  // App policy, not SDK: once the user declines the smart-account upgrade, stop offering it this session.
  const [allowAccountUpgrade, setAllowAccountUpgrade] = useState(true);

  // The delivery hook — if any — that the registry accepts for this destination chain + output token
  // (HyperCore on HyperEVM+USDC, Flint on Ethereum+USDC today). Resolved from the registry rather than
  // pinned to one kind, so a newly registered hook surfaces here without touching this component.
  const availableHookKind = useMemo(
    () => resolveAvailableHookKind(dst.chain, dst.token?.address),
    [dst.chain, dst.token],
  );

  // Reset the toggle whenever the resolved hook kind changes (including to/from `undefined`) — the
  // checkbox must never carry an opt-in for a hook the user didn't see. Without this, checking the box
  // for one destination and then switching to a different destination that resolves a different hook
  // kind would silently submit that other hook instead.
  // biome-ignore lint/correctness/useExhaustiveDependencies: availableHookKind is the intentional reset trigger, not a value read in the effect
  useEffect(() => {
    setDeliveryHookEnabled(false);
  }, [availableHookKind]);

  const onChangeDirection = () => {
    setSrc(dst);
    setDst(src);
  };

  const onSrcChainChange = (chainId: SpokeChainKey) => {
    const token = getSolverTokens(chainId)[0];
    if (token) setSrc({ chain: chainId, token });
  };

  const onDestChainChange = (chainId: SpokeChainKey) => {
    const token = getSolverTokens(chainId)[0];
    if (token) setDst({ chain: chainId, token });
  };

  // Balance fetching- Fetch source token balance for the connected wallet
  const { data: sourceBalances } = useBalances({
    params: {
      chainKey: src.chain,
      tokens: src.token ? [src.token] : [],
      address: sourceAccount.address,
    },
  });
  const sourceTokenBalance = sourceBalances?.[src.token?.address ?? ''] ?? 0n;

  // Fetch destination token balance for the connected wallet
  const { data: destBalances } = useBalances({
    params: {
      chainKey: dst.chain,
      tokens: dst.token ? [dst.token] : [],
      address: destAccount.address,
    },
  });
  const destTokenBalance = destBalances?.[dst.token?.address ?? ''] ?? 0n;

  // Bitcoin trading wallet balances
  const sourceTradingAddress =
    src.chain === ChainKeys.BITCOIN_MAINNET && sourceAccount.address
      ? loadRadfiSession(sourceAccount.address)?.tradingAddress
      : undefined;
  const destTradingAddress =
    dst.chain === ChainKeys.BITCOIN_MAINNET && destAccount.address
      ? loadRadfiSession(destAccount.address)?.tradingAddress
      : undefined;
  const sourceBitcoinWallet =
    src.chain === ChainKeys.BITCOIN_MAINNET
      ? (sourceWalletProvider as GetWalletProviderType<typeof ChainKeys.BITCOIN_MAINNET> | undefined)
      : undefined;
  const destBitcoinWallet =
    dst.chain === ChainKeys.BITCOIN_MAINNET
      ? (destWalletProvider as GetWalletProviderType<typeof ChainKeys.BITCOIN_MAINNET> | undefined)
      : undefined;
  const { data: srcTradingBal } = useTradingWalletBalance({
    params: { walletProvider: sourceBitcoinWallet, tradingAddress: sourceTradingAddress },
  });
  const { data: destTradingBal } = useTradingWalletBalance({
    params: { walletProvider: destBitcoinWallet, tradingAddress: destTradingAddress },
  });

  const payload = useMemo(() => {
    if (!src.token || !dst.token) {
      return undefined;
    }

    if (Number(sourceAmount) <= 0) {
      return undefined;
    }

    return {
      token_src: src.token.address,
      token_src_blockchain_id: src.chain,
      token_dst: dst.token.address,
      token_dst_blockchain_id: dst.chain,
      amount: parseUnits(sourceAmount, src.token.decimals),
      quote_type: 'exact_input',
    } satisfies SolverIntentQuoteRequest;
  }, [src.token, dst.token, src.chain, dst.chain, sourceAmount]);

  const quoteQuery = useQuote({ params: { payload } });

  const quote = useMemo(() => {
    if (quoteQuery.data?.ok) {
      return quoteQuery.data.value;
    }

    return undefined;
  }, [quoteQuery]);

  const exchangeRate = useMemo(() => {
    return calculateExchangeRate(
      new BigNumber(sourceAmount),
      new BigNumber(formatUnits(quote?.quoted_amount ?? 0n, dst.token?.decimals ?? 0)),
    );
  }, [quote, sourceAmount, dst.token]);

  const minOutputAmount = useMemo(() => {
    if (!quote?.quoted_amount) return undefined;
    const amount = new BigNumber(quote.quoted_amount)
      .multipliedBy(new BigNumber(100).minus(new BigNumber(slippage)))
      .div(100);
    // Mid-edit input ("", "-") is NaN, and BigInt("NaN") throws during render.
    return amount.isFinite() && amount.gte(0) ? amount : undefined;
  }, [quote, slippage]);
  // A 0 minimum accepts any fill, and the Stellar trustline check never runs on it.
  const isZeroMinOutput = minOutputAmount?.integerValue().lte(0) ?? false;

  const speedTier = useMemo(
    () =>
      src.token && dst.token ? sodax.swaps.getSwapSpeedTier({ srcToken: src.token, dstToken: dst.token }) : undefined,
    [sodax, src.token, dst.token],
  );

  const onSourceAmountChange = (value: string) => {
    setSourceAmount(value);
  };

  const createIntentOrderPayload = async () => {
    // Drop the previous order first: the dialog is already open, and a slow or failed build must not leave it confirmable.
    const buildId = ++buildIdRef.current;
    setIntentOrderPayload(undefined);
    setActionError(null);

    if (!quote) {
      console.error('Quote undefined');
      return;
    }

    if (!src.token || !dst.token) {
      console.error('sourceToken or destToken undefined');
      return;
    }

    if (!minOutputAmount) {
      console.error('minOutputAmount undefined');
      return;
    }

    if (isZeroMinOutput) {
      console.error('minOutputAmount rounds to 0');
      return;
    }

    if (!sourceAccount.address) {
      console.error('sourceAccount.address undefined');
      return;
    }

    if (!destAccount.address) {
      console.error('destAccount.address undefined');
      return;
    }

    if (!sourceWalletProvider) {
      console.error('sourceWalletProvider undefined');
      return;
    }

    // Bitcoin delivery must target the Bound Exchange trading wallet (never the personal wallet). Block
    // when there's no signed-in trading wallet rather than silently delivering to the personal one.
    let dstAddress = destAccount.address;
    if (dst.chain === ChainKeys.BITCOIN_MAINNET) {
      const tradingAddress = loadRadfiSession(destAccount.address)?.tradingAddress;
      if (!tradingAddress) {
        console.error('Bitcoin destination requires a Bound Exchange trading wallet — sign in first');
        return;
      }
      dstAddress = tradingAddress;
    }

    // Delivery hook: select it by kind and keep dstAddress as the recipient (the user's own address on
    // the destination chain). The SDK resolves the hook's deployed address and encodes the payload.
    const hookRequest = deliveryHookEnabled && availableHookKind ? toHookRequest(availableHookKind) : undefined;

    const deadline = await sodax.swaps.getSwapDeadline(BigInt(swapDeadlineSeconds(src.chain)));
    if (!deadline.ok) {
      console.error('could not read the hub clock for the deadline', deadline.error);
      if (buildId === buildIdRef.current)
        setActionError('Could not read the time from Sonic. Close this and try again.');
      return;
    }

    const createIntentParams = {
      inputToken: src.token.address, // The address of the input token on hub chain
      outputToken: dst.token.address, // The address of the output token on hub chain
      inputAmount: parseUnits(sourceAmount, src.token.decimals), // The amount of input tokens
      // The minimum amount of output tokens to accept
      minOutputAmount: forceNoFill ? quote.quoted_amount * 2n : BigInt(minOutputAmount.toFixed(0)),
      deadline: deadline.value, // Optional timestamp after which intent expires (0 = no deadline)
      allowPartialFill: false, // Whether the intent can be partially filled
      srcChainKey: src.chain, // Chain ID where input tokens originate
      dstChainKey: dst.chain, // Chain ID where output tokens should be delivered
      srcAddress: await sourceWalletProvider.getWalletAddress(), // Source address (original address on spoke chain)
      dstAddress, // Recipient — Bitcoin: trading wallet; others: personal wallet (hook keeps this as recipient)
      solver: '0x0000000000000000000000000000000000000000', // Optional specific solver address (address(0) = any solver)
      data: '0x', // Additional arbitrary data
      // When set, the SDK routes the output through this hook (overrides dstAddress, encodes deliveryData).
      hook: hookRequest,
      // Where a cancelled or expired intent refunds; omitted, it refunds to srcAddress.
      ...(refundAddress.trim() ? { refundAddress: refundAddress.trim() } : {}),
    } satisfies CreateIntentParams;

    if (buildId !== buildIdRef.current) return;
    setIntentOrderPayload(createIntentParams);
    return createIntentParams;
  };

  const { isWrongChain, handleSwitchChain } = useEvmSwitchChain({ xChainId: src.chain });
  const { isWrongChain: isDstWrongChain, handleSwitchChain: handleDstSwitchChain } = useEvmSwitchChain({
    xChainId: dst.chain,
  });

  const submittedSummary = useRef<OrderSummary | undefined>(undefined);
  const lifecycle = useSwapLifecycle({
    intentParams: intentOrderPayload,
    srcWalletProvider: sourceWalletProvider,
    dstWalletProvider: destWalletProvider,
    chainSwitch: { isWrongChain, switchChain: handleSwitchChain },
    dstChainSwitch: { isWrongChain: isDstWrongChain, switchChain: handleDstSwitchChain },
    externalBlocked:
      (src.chain === ChainKeys.BITCOIN_MAINNET && !isBitcoinReady) ||
      (dst.chain === ChainKeys.BITCOIN_MAINNET && !isDestBitcoinReady),
    allowAccountUpgrade,
    mutationOptions: {
      onSuccess: ({ solverExecutionResponse: response, intent, intentDeliveryInfo }) => {
        setOrders(prev =>
          appendOrder(prev, {
            mode: 'solver',
            intentHash: response.intent_hash,
            orderId: intent.intentId.toString(),
            dstTxHash: intentDeliveryInfo.dstTxHash as string,
            srcTxHash: intentDeliveryInfo.srcTxHash,
            srcChainKey: intentDeliveryInfo.srcChainKey,
            statusEndpoint: sodax.config.solver.solverApiEndpoint,
            createdAt: Date.now(),
            summary: submittedSummary.current ?? buildOrderSummary(src, dst, sourceAmount, quote?.quoted_amount),
            intent: toStoredIntent(intent),
            refundAddress: intentOrderPayload?.refundAddress,
          }),
        );
      },
    },
  });
  const { state, stellar, nearStorage } = lifecycle;
  const isActing = stellar.isActivating || stellar.isRequestingTrustline || nearStorage.isRegistering;
  const upgradeDeclined =
    state.kind === 'failed' && isSodaxError(state.error) && state.error.context?.reason === ACCOUNT_UPGRADE_DECLINED;
  // The lifecycle holds a swap that may still land whatever the params, so the dialog keeps showing that order.
  const holdsSentSwap =
    state.kind === 'submitting' || state.kind === 'unconfirmed' || (state.kind === 'pending' && !!state.error);

  const swapWithoutUpgrade = async (): Promise<void> => {
    setAllowAccountUpgrade(false);
    lifecycle.reset();
    // The form may have changed since the declined attempt, so confirm an order built from it now.
    if (await createIntentOrderPayload()) setOpen(true);
  };

  const handlePrimary = async (): Promise<void> => {
    setActionError(null);
    const swapping = state.kind === 'ready';
    // Resuming a batch keeps the summary snapshotted when it was sent; its failures land in `state` too.
    const callsSwap = swapping || state.kind === 'unconfirmed';
    // onSuccess runs with the latest render's values; snapshot what the user confirmed instead.
    if (swapping) submittedSummary.current = buildOrderSummary(src, dst, sourceAmount, quote?.quoted_amount);
    if (callsSwap) setOpen(false);
    const result = await lifecycle.next();
    if (!callsSwap && result && !result.ok) {
      setActionError(formatMutationFailureMessage(result.error, 'Action failed'));
    }
  };

  const disconnect = useXDisconnect();
  const handleSourceAccountDisconnect = () => {
    disconnect({ xChainType: getXChainType(src.chain) as ChainType });
  };

  const handleDestAccountDisconnect = () => {
    disconnect({ xChainType: getXChainType(dst.chain) as ChainType });
  };

  return (
    <Card className="w-full max-w-lg mx-auto">
      <CardHeader>
        <CardTitle className="text-xl sm:text-2xl font-bold text-center">Cross-Chain Swap (SDK)</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-2">
          <SelectChain
            chainList={swappableChains}
            value={src.chain}
            setChain={onSrcChainChange}
            placeholder={'Select source chain'}
            id={'source-chain'}
            label={'From'}
          />
        </div>
        <div className="flex space-x-2">
          <div className="grow">
            <Input
              type="number"
              aria-label="Source amount"
              placeholder="0.0"
              value={sourceAmount}
              onChange={e => onSourceAmountChange(e.target.value)}
            />
          </div>
          <SelectToken
            tokens={getSolverTokens(src.chain)}
            value={src.token?.symbol}
            onSelect={token => setSrc(prev => ({ ...prev, token }))}
            className="w-[110px]"
          />
        </div>
        <div className="mix-blend-multiply text-black text-(length:--body-comfortable) font-medium flex gap-1">
          <span>Balance:</span>
          <span className="inline">
            {formatTokenAmount(
              src.chain === ChainKeys.BITCOIN_MAINNET && srcTradingBal ? srcTradingBal.btcSatoshi : sourceTokenBalance,
              src.token?.decimals ?? 0,
              5,
            )}
          </span>
        </div>
        <div className="grow">
          <Label htmlFor="fromAddress">Source address</Label>
          <div className="flex items-center gap-2">
            <Input id="fromAddress" type="text" placeholder="" value={sourceAccount.address || ''} disabled={true} />
            {sourceAccount.address ? (
              <Button onClick={handleSourceAccountDisconnect}>Disconnect</Button>
            ) : (
              <Button onClick={openWalletModal} aria-label="Connect source wallet">
                Connect
              </Button>
            )}
          </div>
        </div>

        <BitcoinPayerNotice chainKey={src.chain} address={sourceAccount.address} />

        {sourceBitcoinWallet && (
          <BitcoinSetupPanel
            walletProvider={sourceBitcoinWallet}
            onReadyChange={setIsBitcoinReady}
            nativeBalance={sourceTokenBalance}
          />
        )}

        <div className="flex justify-center">
          <Button variant="outline" size="icon" onClick={() => onChangeDirection()}>
            <ArrowDownUp className="h-4 w-4" />
          </Button>
        </div>
        <div className="space-y-2">
          <SelectChain
            chainList={swappableChains}
            value={dst.chain}
            setChain={onDestChainChange}
            placeholder={'Select destination chain'}
            id={'dest-chain'}
            label={'To'}
          />
        </div>
        <div className="flex space-x-2">
          <div className="grow">
            <Input
              type="number"
              aria-label="Quoted amount"
              placeholder="0.0"
              value={quote ? formatUnits(quote?.quoted_amount, dst.token?.decimals ?? 0) : ''}
              readOnly
            />
          </div>
          <SelectToken
            tokens={getSolverTokens(dst.chain)}
            value={dst.token?.symbol}
            onSelect={token => setDst(prev => ({ ...prev, token }))}
            className="w-[110px]"
          />
        </div>
        <div className="mix-blend-multiply text-black text-(length:--body-comfortable) font-medium flex gap-1">
          <span>Balance:</span>
          <span className="inline">
            {!destAccount.address || canPayFrom(dst.chain, destAccount.address)
              ? formatTokenAmount(
                  dst.chain === ChainKeys.BITCOIN_MAINNET && destTradingBal
                    ? destTradingBal.btcSatoshi
                    : destTokenBalance,
                  dst.token?.decimals ?? 0,
                  4,
                )
              : '—'}
          </span>
        </div>
        <div className="grow">
          <Label htmlFor="toAddress">Destination address</Label>
          <div className="flex items-center gap-2">
            <Input
              id="toAddress"
              type="text"
              value={
                dst.chain === ChainKeys.BITCOIN_MAINNET && destAccount.address
                  ? loadRadfiSession(destAccount.address)?.tradingAddress || destAccount.address
                  : destAccount.address || ''
              }
              placeholder=""
              disabled={true}
            />
            {destAccount.address ? (
              <Button onClick={handleDestAccountDisconnect}>Disconnect</Button>
            ) : (
              <Button onClick={openWalletModal}>Connect</Button>
            )}
          </div>
        </div>

        <div className="grow">
          <Label htmlFor="refundAddress">Refund address (optional)</Label>
          <Input
            id="refundAddress"
            type="text"
            value={refundAddress}
            onChange={e => setRefundAddress(e.target.value)}
            placeholder={`${getChainName(src.chain) ?? src.chain} address for a cancelled or expired swap's refund`}
          />
        </div>

        {destBitcoinWallet && (
          <BitcoinSetupPanel
            walletProvider={destBitcoinWallet}
            onReadyChange={setIsDestBitcoinReady}
            nativeBalance={destTokenBalance}
            isDestination
          />
        )}
      </CardContent>
      <CardFooter className="flex flex-col space-y-4">
        <div className="w-full text-sm text-muted-foreground">
          <div className="flex justify-between items-center gap-2">
            <span>Exchange Rate</span>
            <span className="text-right">
              1 {src.token?.symbol} ≈ {exchangeRate.toString()} {dst.token?.symbol}
            </span>
          </div>
          <div className="flex justify-between items-center gap-2">
            <span>Slippage:</span>
            <div className="flex items-center gap-2">
              <Input type="number" value={slippage} onChange={e => setSlippage(e.target.value)} />
              <span>%</span>
            </div>
          </div>

          <div className="flex justify-between items-center gap-2">
            <span>Minimum Output Amount</span>
            <span className="text-right">
              {forceNoFill && quote
                ? formatUnits(quote.quoted_amount * 2n, dst.token?.decimals ?? 0)
                : minOutputAmount
                  ? formatUnits(BigInt(minOutputAmount.toFixed(0)), dst.token?.decimals ?? 0)
                  : '0'}{' '}
              {dst.token?.symbol}
            </span>
          </div>

          <div className="flex justify-between items-center gap-2">
            <span>Estimated Settlement</span>
            <span className="text-right">
              {speedTier ? `~${speedTier.estimatedSeconds}s (${speedTier.tier})` : '—'}
            </span>
          </div>
        </div>

        <div className="wrap-anywhere">
          {quoteQuery.data?.ok === false && <div className="text-red-500">{quoteQuery.data.error.detail.message}</div>}
          {isZeroMinOutput && <div className="text-red-500">The minimum output rounds to 0. Lower the slippage.</div>}
        </div>

        <div className="flex items-center gap-2 w-full">
          <label htmlFor="force-no-fill-toggle" className="text-sm font-medium cursor-pointer">
            Don't fill (test refund): asks for twice the quote, so the swap can only be cancelled or expire
          </label>
          <input
            id="force-no-fill-toggle"
            type="checkbox"
            checked={forceNoFill}
            onChange={e => setForceNoFill(e.target.checked)}
            className="h-4 w-4 cursor-pointer"
          />
        </div>

        {availableHookKind && (
          <div className="flex items-center gap-2 w-full">
            <label htmlFor="delivery-hook-toggle" className="text-sm font-medium cursor-pointer">
              {HOOK_LABELS[availableHookKind]}
            </label>
            <input
              id="delivery-hook-toggle"
              type="checkbox"
              checked={deliveryHookEnabled}
              onChange={e => setDeliveryHookEnabled(e.target.checked)}
              className="h-4 w-4 cursor-pointer"
            />
          </div>
        )}

        <Dialog
          open={open}
          onOpenChange={(nextOpen): void => {
            setOpen(nextOpen);
            if (nextOpen) {
              setActionError(null);
              // A finished swap for the same params would otherwise greet the user as "Swap again".
              if (state.kind === 'settled' || state.kind === 'failed') lifecycle.reset();
            }
          }}
        >
          <DialogTrigger asChild>
            <Button
              variant="outline"
              disabled={(isZeroMinOutput || !canPay) && !holdsSentSwap}
              onClick={() => {
                if (!holdsSentSwap) void createIntentOrderPayload();
              }}
            >
              Swap
            </Button>
          </DialogTrigger>
          <DialogContent className="max-w-3xl">
            <DialogHeader>
              <DialogTitle>Intent Swap Order</DialogTitle>
              <DialogDescription>See details of intent order.</DialogDescription>
            </DialogHeader>
            <div className="">
              <div className="flex flex-col wrap-anywhere">
                <div>
                  inputToken: {intentOrderPayload?.inputToken} on {intentOrderPayload?.srcChainKey}
                </div>
                <div>
                  outputToken: {intentOrderPayload?.outputToken} on {intentOrderPayload?.dstChainKey}
                </div>
                <div>inputAmount: {formatUnits(intentOrderPayload?.inputAmount ?? 0n, src.token?.decimals ?? 0)}</div>
                <div>deadline: {new Date(Number(intentOrderPayload?.deadline) * 1000).toLocaleString()}</div>
                <div>allowPartialFill: {intentOrderPayload?.allowPartialFill.toString()}</div>
                <div>srcAddress: {intentOrderPayload?.srcAddress}</div>
                {intentOrderPayload?.refundAddress && <div>refundAddress: {intentOrderPayload.refundAddress}</div>}
                <div>dstAddress: {intentOrderPayload?.dstAddress}</div>
                <div>solver: {intentOrderPayload?.solver}</div>
                <div>data: {intentOrderPayload?.data}</div>
                <div>amount: {formatUnits(intentOrderPayload?.inputAmount ?? 0n, src.token?.decimals ?? 0)}</div>
                <div>
                  outputAmount: {formatUnits(intentOrderPayload?.minOutputAmount ?? 0n, dst.token?.decimals ?? 0)}
                </div>
                {stellar.needsActivation && (
                  <div className="text-red-500">
                    Destination Stellar account does not exist yet — activate it to proceed. SODAX sponsors the reserve,
                    so this is free.
                  </div>
                )}
                {stellar.needsFunding && (
                  <div className="text-red-500">
                    Destination Stellar account holds no XLM, so it cannot pay for a trustline. Send it some XLM first —
                    receiving XLM needs no trustline.
                  </div>
                )}
                {stellar.needsIssuerAuthorization && (
                  <div className="text-red-500">
                    The token issuer has not authorized this Stellar account's trustline. Only the issuer can fix that.
                  </div>
                )}
                {stellar.needsTrustline && (
                  <div className="text-red-500">Insufficient Stellar trustline (request trustline to proceed)</div>
                )}
                {stellar.checkFailed && (
                  <div className="text-red-500">
                    Couldn't check the destination Stellar account, so the swap is on hold
                    {stellar.error ? `: ${stellar.error.message}` : ''}
                  </div>
                )}
                {nearStorage.needsRegistration && (
                  <div className="text-red-500">
                    Recipient is not storage-registered for this token on NEAR (register storage to proceed)
                  </div>
                )}
                {state.kind === 'ready' && state.approvalStrategy === 'atomic-batch' && (
                  <div className="text-sm text-muted-foreground">
                    Your wallet sends the approval and the swap as one batch. MetaMask may first ask to upgrade the
                    account to a smart account (same address).
                  </div>
                )}
                {lifecycle.error ? (
                  <div className="text-red-500 text-sm">
                    {formatMutationFailureMessage(lifecycle.error, 'Swap failed')}
                  </div>
                ) : null}
                {actionError ? <div className="text-red-500 text-sm">{actionError}</div> : null}
              </div>
            </div>
            <DialogFooter>
              {intentOrderPayload ? (
                <Button
                  className="w-full"
                  type="button"
                  onClick={handlePrimary}
                  disabled={isPassive(state) || isActing || stellar.isChecking}
                >
                  {isActing || state.kind === 'checking' || state.kind === 'submitting' ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    state.kind === 'ready' && <ArrowLeftRight className="mr-2 h-4 w-4" />
                  )}
                  {primaryLabel(state)}
                </Button>
              ) : (
                <span>Intent Order undefined</span>
              )}
            </DialogFooter>
          </DialogContent>
        </Dialog>
        {(state.kind === 'submitting' ||
          state.kind === 'pending' ||
          state.kind === 'unconfirmed' ||
          state.kind === 'settled' ||
          state.kind === 'failed') && (
          <div className="w-full text-sm space-y-1" role="status">
            {state.kind === 'submitting' && (
              <div>
                Swap in progress…
                {intentOrderPayload?.srcChainKey === ChainKeys.BITCOIN_MPC_MAINNET &&
                  ' Bitcoin takes 10 to 60 minutes. Keep this page open.'}
              </div>
            )}
            {state.kind === 'pending' && (
              <>
                <div>
                  {state.srcTxHash
                    ? `Swap in progress — source tx ${state.srcTxHash}`
                    : 'Swap may have been submitted. Recover the original transaction before retrying.'}
                </div>
                {state.error && (
                  <div className="text-amber-600">
                    {formatMutationFailureMessage(state.error, 'Swap hit an error')}
                    {state.srcTxHash && ' — it may still complete.'}
                  </div>
                )}
                {/* The status read can stop polling without an error, so stopping is always on offer. */}
                <button type="button" className="underline" onClick={lifecycle.reset}>
                  Stop tracking
                </button>
              </>
            )}
            {state.kind === 'unconfirmed' && (
              <div className="text-amber-600">
                Your wallet sent the swap (batch {state.batchId}) but it was not confirmed in time. It may still land —
                check the batch again to finish the swap once it does.{' '}
                <button type="button" className="underline" onClick={lifecycle.reset}>
                  Start over
                </button>
              </div>
            )}
            {state.kind === 'settled' && <div>Swap settled.</div>}
            {state.kind === 'failed' && !upgradeDeclined && (
              <div className="text-red-500">{formatMutationFailureMessage(state.error, 'Swap failed')}</div>
            )}
            {upgradeDeclined && (
              <div className="text-amber-600">
                You declined the smart account upgrade, so nothing was sent.{' '}
                <button type="button" className="underline" onClick={() => void swapWithoutUpgrade()}>
                  Swap without upgrading (2 signatures)
                </button>
              </div>
            )}
          </div>
        )}
      </CardFooter>
    </Card>
  );
}
