// #region ensure
import type { IXrpWalletProvider, Sodax } from '@sodax/sdk';

/** Sets the trustline `address` needs to receive `token`. Returns the TrustSet hash, or undefined if none was needed. */
export async function ensureXrpTrustline(
  sodax: Sodax,
  address: string,
  token: string,
  minOutputAmount: bigint,
  walletProvider: IXrpWalletProvider,
): Promise<string | undefined> {
  // A fill can deliver more than minOutputAmount, so the SDK asks for room for twice that amount.
  const maxAmount = minOutputAmount * 2n;
  const readiness = await sodax.spoke.xrp.checkDestination({ address, token, amount: minOutputAmount, maxAmount });
  if (readiness.ready) return undefined;

  // Every other reason needs the account owner or the issuer to act.
  if (readiness.reason !== 'no_trustline' && readiness.reason !== 'trustline_limit') {
    throw new Error(`This account cannot receive the token: ${readiness.reason}`);
  }
  if (!(await sodax.spoke.xrp.canAffordTrustline({ address, token }))) {
    throw new Error('Not enough spendable XRP for the trustline');
  }

  const trustSet = await sodax.spoke.xrp.requestTrustline<false>({ srcAddress: address, token, walletProvider });
  if (!trustSet.ok) {
    throw new Error('Trustline not confirmed: check the account before signing again', { cause: trustSet.error });
  }
  return trustSet.value;
}
// #endregion ensure
