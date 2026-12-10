import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useWalletProvider, useXAccount } from '@sodax/wallet-sdk-react';
import {
  bitcoinMpcSupportedTokens,
  ChainKeys,
  encodeContractCalls,
  getUnmetMpcPayoutMinimum,
  useGetUserHubWalletAddress,
  useHubAssetBalances,
  useSodaxContext,
  useWithdrawHubAsset,
} from '@sodax/dapp-kit';
import { Loader2, RefreshCw, Wallet } from 'lucide-react';
import type { Address } from 'viem';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { formatTokenAmount, getChainExplorerTxUrl, getReadableTxError } from '@/lib/utils';
import { useAppStore } from '@/zustand/useAppStore';

const CHAIN = ChainKeys.BITCOIN_MPC_MAINNET;
const BTC = bitcoinMpcSupportedTokens.BTC;
/** Relay status changes at Bitcoin block pace; a slower poll is enough. */
const STATUS_POLL_MS = 30_000;

const parseSats = (text: string): bigint | undefined => (/^\d+$/.test(text) ? BigInt(text) : undefined);
const sats = (value: bigint) => `${value.toLocaleString()} sat (${formatTokenAmount(value, BTC.decimals, 8)} BTC)`;

/** Relay record `txs` entries, each linked to its chain's explorer when the chain is known. */
function RelayTxs({ txs }: { txs?: Record<string, { chain: string; hash: string }> }) {
  if (!txs) return null;
  const chainKeyOf = (chain: string) =>
    chain === '322' ? CHAIN : chain === '146' ? ChainKeys.SONIC_MAINNET : undefined;
  return (
    <ul className="text-xs space-y-1">
      {Object.entries(txs).map(([leg, tx]) => {
        const chainKey = chainKeyOf(tx.chain);
        const url = chainKey ? getChainExplorerTxUrl(chainKey, tx.hash) : undefined;
        return (
          <li key={leg} className="font-mono break-all">
            {leg}:{' '}
            {url ? (
              <a href={url} target="_blank" rel="noreferrer" className="underline">
                {tx.hash}
              </a>
            ) : (
              tx.hash
            )}
          </li>
        );
      })}
    </ul>
  );
}

/**
 * MPC Bitcoin (relay id 322): deposit native BTC from the connected wallet's own address and withdraw it back. The
 * Bitcoin wallet connection is shared with RadFi Bitcoin, so the same modal entry connects it.
 */
export default function BitcoinMpcPage() {
  const { sodax } = useSodaxContext();
  const { openWalletModal } = useAppStore();
  const xAccount = useXAccount({ xChainId: CHAIN });
  const walletProvider = useWalletProvider({ xChainId: CHAIN });
  const address = xAccount?.address;

  const { data: hubWallet } = useGetUserHubWalletAddress({ params: { spokeChainId: CHAIN, spokeAddress: address } });
  const btcBalance = useQuery({
    queryKey: ['demo', 'bitcoinMpc', 'balance', address],
    queryFn: () =>
      sodax.spoke.bitcoinMpc.getDeposit({ srcChainKey: CHAIN, srcAddress: address ?? '', token: BTC.address }),
    enabled: !!address,
  });
  const hubBalances = useHubAssetBalances({ params: { chainKey: CHAIN, srcAddress: address } });
  const wrapped = hubBalances.data?.find(b => b.hubAssetAddress === BTC.hubAsset.toLowerCase())?.balance ?? 0n;

  const [depositText, setDepositText] = useState('20000');
  const [depositTxid, setDepositTxid] = useState<string>();
  const [depositError, setDepositError] = useState<string>();
  const [isDepositing, setIsDepositing] = useState(false);

  const depositRecord = useQuery({
    queryKey: ['demo', 'bitcoinMpc', 'deposit', depositTxid],
    queryFn: async () => {
      const record = await sodax.spoke.getMpcRelayDeposit(CHAIN, depositTxid ?? '');
      if (!record) throw new Error('MPC Bitcoin is not an MPC-relay chain in this SDK build');
      if (!record.ok) throw record.error;
      return record.value;
    },
    enabled: !!depositTxid,
    refetchInterval: query => (query.state.data?.status === 'minted' ? false : STATUS_POLL_MS),
  });

  const handleDeposit = async () => {
    const amount = parseSats(depositText);
    if (!address || !walletProvider || !hubWallet || amount === undefined) return;
    setDepositError(undefined);
    setIsDepositing(true);
    try {
      // An empty payload: the wrapped BTC stays in the hub wallet, ready to withdraw or use elsewhere.
      const result = await sodax.spoke.deposit({
        srcChainKey: CHAIN,
        srcAddress: address,
        to: hubWallet,
        token: BTC.address,
        amount,
        data: encodeContractCalls([]),
        walletProvider,
      });
      if (!result.ok) throw result.error;
      setDepositTxid(String(result.value));
      void btcBalance.refetch();
    } catch (error) {
      setDepositError(getReadableTxError(error));
    } finally {
      setIsDepositing(false);
    }
  };

  const [withdrawText, setWithdrawText] = useState('10000');
  const [trackingId, setTrackingId] = useState<string>();
  const [withdrawError, setWithdrawError] = useState<string>();
  const { mutateAsync: withdrawHubAsset, isPending: isWithdrawing } = useWithdrawHubAsset();
  const withdrawAmount = parseSats(withdrawText);
  const unmet =
    withdrawAmount === undefined ? undefined : getUnmetMpcPayoutMinimum({ token: BTC, amount: withdrawAmount });

  const withdrawalRecord = useQuery({
    queryKey: ['demo', 'bitcoinMpc', 'withdrawal', trackingId],
    queryFn: async () => {
      const record = await sodax.spoke.bitcoinMpc.getWithdrawalRecord(trackingId ?? '');
      if (!record.ok) throw record.error;
      return record.value;
    },
    enabled: !!trackingId,
    refetchInterval: query =>
      query.state.data?.status === 'released' || query.state.data?.status === 'failed' ? false : STATUS_POLL_MS,
  });

  const handleWithdraw = async () => {
    if (!address || !walletProvider || withdrawAmount === undefined || unmet) return;
    setWithdrawError(undefined);
    try {
      // Burns wrapped BTC from the hub wallet; the relay pays it, less its fee, to this wallet's own address.
      const id = await withdrawHubAsset({
        params: { srcChainKey: CHAIN, srcAddress: address, token: BTC.address as Address, amount: withdrawAmount },
        walletProvider,
      });
      setTrackingId(String(id));
      void hubBalances.refetch();
    } catch (error) {
      setWithdrawError(getReadableTxError(error));
    }
  };

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 p-4">
      <Card>
        <CardHeader>
          <CardTitle>MPC Bitcoin</CardTitle>
          <p className="text-sm text-muted-foreground">
            Native BTC over the MPC relay, straight from your own <code>1…</code>, <code>bc1q…</code> or{' '}
            <code>bc1p…</code> address. No trading wallet. The Bitcoin wallet you connect here also serves RadFi
            Bitcoin.
          </p>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          {!address ? (
            <Button onClick={openWalletModal}>
              <Wallet className="mr-2 h-4 w-4" /> Connect a Bitcoin wallet
            </Button>
          ) : (
            <>
              <div>
                Address: <span className="font-mono break-all">{address}</span>
              </div>
              <div>
                Hub wallet: <span className="font-mono break-all">{hubWallet ?? '…'}</span>
              </div>
              <div className="flex items-center gap-2">
                <span>BTC (confirmed): {btcBalance.data === undefined ? '…' : sats(btcBalance.data)}</span>
              </div>
              <div className="flex items-center gap-2">
                <span>Wrapped BTC in hub wallet: {hubBalances.isLoading ? '…' : sats(wrapped)}</span>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label="Refresh balances"
                  onClick={() => {
                    void btcBalance.refetch();
                    void hubBalances.refetch();
                  }}
                >
                  <RefreshCw className="h-4 w-4" />
                </Button>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Deposit BTC</CardTitle>
          <p className="text-sm text-muted-foreground">
            Pays the relay reserve with an <code>OP_RETURN</code> memo, from your confirmed UTXOs. It mints to your hub
            wallet after one Bitcoin confirmation.
          </p>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="space-y-1">
            <Label htmlFor="deposit-sats">Amount (sats)</Label>
            <Input id="deposit-sats" value={depositText} onChange={e => setDepositText(e.target.value.trim())} />
          </div>
          <Button
            onClick={handleDeposit}
            disabled={!address || !hubWallet || parseSats(depositText) === undefined || isDepositing}
          >
            {isDepositing && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Deposit
          </Button>
          {depositError && <p className="text-sm text-destructive">{depositError}</p>}
          {depositTxid && (
            <div className="space-y-1 text-sm">
              <div>
                Status: <b>{depositRecord.data?.status ?? 'waiting for the relay'}</b>
              </div>
              <RelayTxs txs={depositRecord.data?.txs ?? { source: { chain: '322', hash: depositTxid } }} />
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Withdraw BTC</CardTitle>
          <p className="text-sm text-muted-foreground">
            Burns wrapped BTC from your hub wallet, authorised by a BIP-322 message signature. The relay keeps a 2,000
            sat fee and pays the rest to your address.
          </p>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="space-y-1">
            <Label htmlFor="withdraw-sats">Amount (sats)</Label>
            <Input id="withdraw-sats" value={withdrawText} onChange={e => setWithdrawText(e.target.value.trim())} />
            {unmet && (
              <p className="text-xs text-destructive">
                A payout must be {unmet.inclusive ? 'at least' : 'more than'} {unmet.minimum.toLocaleString()} sat.
              </p>
            )}
          </div>
          <Button
            onClick={handleWithdraw}
            disabled={!address || withdrawAmount === undefined || !!unmet || withdrawAmount > wrapped || isWithdrawing}
          >
            {isWithdrawing && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Withdraw
          </Button>
          {withdrawError && <p className="text-sm text-destructive">{withdrawError}</p>}
          {trackingId && (
            <div className="space-y-1 text-sm">
              <div>
                Tracking ID: <span className="font-mono break-all">{trackingId}</span>
              </div>
              <div>
                Status: <b>{withdrawalRecord.data?.status ?? 'submitted'}</b>
              </div>
              <RelayTxs txs={withdrawalRecord.data?.txs} />
            </div>
          )}
        </CardContent>
      </Card>
    </main>
  );
}
