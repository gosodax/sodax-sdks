import 'dotenv/config';

import {
  bitcoinMpcSupportedTokens,
  ChainKeys,
  encodeContractCalls,
  encodeRecipient,
  getUnmetMpcPayoutMinimum,
  Sodax,
} from '@sodax/sdk';
import { BitcoinWalletProvider } from '@sodax/wallet-sdk-core';
import { encodeFunctionData, erc20Abi, type Hex } from 'viem';

const CHAIN = ChainKeys.BITCOIN_MPC_MAINNET;
const BTC = bitcoinMpcSupportedTokens.BTC;
const transferAbi = [
  {
    type: 'function',
    name: 'transfer',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'token', type: 'address' },
      { name: 'to', type: 'bytes' },
      { name: 'amount', type: 'uint256' },
      { name: 'data', type: 'bytes' },
    ],
    outputs: [],
  },
] as const;

const USAGE = `pnpm bitcoin-mpc deposit|withdraw <sats> --dry-run|--send
  deposit   pays <sats> BTC to the relay reserve, minted to your hub wallet as wrapped BTC (empty payload)
  withdraw  burns <sats> wrapped BTC from your hub wallet; the relay pays it, less its fee, to your address
Set BTC_PRIVATE_KEY (hex) and BTC_ADDRESS_TYPE (P2WPKH or P2TR, default P2WPKH).`;

async function main() {
  const [command, satsText, mode] = process.argv.slice(2);
  if (command !== 'deposit' && command !== 'withdraw') {
    console.log(USAGE);
    return;
  }
  if (mode !== '--dry-run' && mode !== '--send') throw new Error('Pass --dry-run or --send');
  if (!satsText || !/^\d+$/.test(satsText)) throw new Error('Expected an amount in sats');
  const amount = BigInt(satsText);

  const privateKey = process.env.BTC_PRIVATE_KEY;
  if (!privateKey || !/^(0x)?[0-9a-fA-F]{64}$/.test(privateKey)) throw new Error('Set BTC_PRIVATE_KEY (32-byte hex)');
  const addressType = process.env.BTC_ADDRESS_TYPE === 'P2TR' ? 'P2TR' : 'P2WPKH';
  const walletProvider = new BitcoinWalletProvider({
    type: 'PRIVATE_KEY',
    privateKey: (privateKey.startsWith('0x') ? privateKey : `0x${privateKey}`) as Hex,
    network: 'MAINNET',
    addressType,
  });
  const srcAddress = await walletProvider.getWalletAddress();
  const sodax = new Sodax();
  const spoke = sodax.spoke.bitcoinMpc;
  const hubWallet = await sodax.hubProvider.getUserHubWalletAddress(srcAddress, CHAIN);
  const wrapped = await sodax.hubProvider.publicClient.readContract({
    address: BTC.hubAsset,
    abi: erc20Abi,
    functionName: 'balanceOf',
    args: [hubWallet],
  });
  console.log(`address     ${srcAddress} (${addressType})`);
  console.log(`hub wallet  ${hubWallet}`);
  console.log(`wrapped BTC ${wrapped} sat`);

  if (command === 'deposit') {
    const params = {
      srcChainKey: CHAIN,
      srcAddress,
      to: hubWallet,
      token: BTC.address,
      amount,
      data: encodeContractCalls([]),
    } as const;
    if (mode === '--dry-run') {
      // Registers the payload with the relay and checks its reserve, hub wallet and memo; signs nothing.
      const raw = await spoke.deposit<true>({ ...params, raw: true });
      console.log('Deposit (not sent):', raw);
      return;
    }
    const txid = await spoke.deposit({ ...params, walletProvider });
    console.log('Deposit txid:', txid);
    const settled = await spoke.waitForDeposit(txid);
    if (!settled.ok) throw settled.error;
    console.log('Deposit settled:', settled.value);
    return;
  }

  const unmet = getUnmetMpcPayoutMinimum({ token: BTC, amount });
  if (unmet) throw new Error(`A BTC payout must be ${unmet.inclusive ? 'at least' : 'over'} ${unmet.minimum} sat`);
  if (wrapped < amount) throw new Error(`Hub wallet holds ${wrapped} sat of wrapped BTC, under ${amount}`);
  const payload = encodeContractCalls([
    {
      address: sodax.hubProvider.chainConfig.addresses.assetManager,
      value: 0n,
      data: encodeFunctionData({
        abi: transferAbi,
        functionName: 'transfer',
        args: [BTC.hubAsset, encodeRecipient(CHAIN, srcAddress), amount, '0x'],
      }),
    },
  ]);
  if (mode === '--dry-run') {
    console.log('Withdrawal payload (not signed or sent):', payload);
    return;
  }
  const trackingId = await spoke.sendMessage<false>({
    srcChainKey: CHAIN,
    srcAddress,
    dstChainKey: ChainKeys.SONIC_MAINNET,
    dstAddress: hubWallet,
    payload,
    walletProvider,
  });
  console.log('Withdrawal tracking ID:', trackingId);
  const settled = await spoke.waitForWithdrawal(trackingId);
  if (!settled.ok) throw settled.error;
  console.log('Withdrawal settled:', settled.value);
}

main().catch((error: unknown) => {
  // Relay and wallet errors may carry signed request data in their causes, so only identifiers are printed.
  if (typeof error === 'object' && error !== null) {
    if ('txHash' in error && typeof error.txHash === 'string') console.error('Resume deposit:', error.txHash);
    if ('trackingId' in error && typeof error.trackingId === 'string') console.error('Resume withdrawal:', error.trackingId);
  }
  console.error(`MPC Bitcoin smoke step failed: ${error instanceof Error ? error.message : String(error)}`);
  console.error('Check any transaction identifier above before repeating a send.');
  process.exitCode = 1;
});
