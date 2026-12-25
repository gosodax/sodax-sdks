// #region supply
import { ChainKeys, type IBitcoinWalletProvider, type Sodax, spokeChainConfig } from '@sodax/sdk';

const BITCOIN = ChainKeys.BITCOIN_MPC_MAINNET;
const BTC = spokeChainConfig[BITCOIN].supportedTokens.BTC;

/** Your own storage, such as localStorage or a database row. */
export type ActionStore = {
  load: () => { id?: string } | undefined;
  save: (action: { id?: string }) => void;
  clear: () => void;
};

/** Asks the user to sign, sends the BTC, and saves its ID. */
export async function sendSupply(
  sodax: Sodax,
  walletProvider: IBitcoinWalletProvider,
  amount: bigint, // sats
  store: ActionStore,
) {
  const srcAddress = await walletProvider.getWalletAddress();

  // Check and save with no `await` in between, so that two tabs cannot both pay.
  if (store.load()) throw new Error('Finish the saved supply first');
  store.save({}); // before the wallet opens
  const created = await sodax.moneyMarket.createSupplyIntent<typeof BITCOIN, false>({
    params: { srcChainKey: BITCOIN, srcAddress, token: BTC.address, amount, action: 'supply' },
    walletProvider,
  });

  // An error that carries an ID means the BTC may have been sent. Without one, nothing was sent.
  const id = created.ok ? created.value.tx : created.error.context?.srcTxHash;
  if (id) store.save({ id });
  else store.clear();
  if (!created.ok) throw created.error;
}

/** Waits for Bitcoin and finishes the supply. Safe to repeat: it never sends BTC. */
export async function finishSupply(sodax: Sodax, store: ActionStore) {
  const { id } = store.load() ?? {};
  if (!id) throw new Error('Interrupted while signing. Check the paying address in a block explorer.');

  const settled = await sodax.spoke.settle({
    chainKey: BITCOIN,
    tx: id,
    direction: 'inbound',
    relayData: { address: '0x', payload: '0x' }, // unused from Bitcoin
  });
  if (!settled.ok) throw settled.error.cause;
  store.clear();
}
// #endregion supply
