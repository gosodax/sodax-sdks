# Email login with Privy

`@sodax/wallet-sdk-react` can add an **"Email (Privy)"** entry to the EVM wallet list. The user enters an
email, types the one-time code Privy sends, and gets an embedded EVM wallet that signs SODAX actions
like any other wallet — `useXAccount`, `useWalletProvider` and the wallet-modal hooks work unchanged.

It is opt-in and lives behind its own import, `@sodax/wallet-sdk-react/privy`. Partners who do not use
it load no Privy code. EVM only.

The integration points are [`src/privy/`](https://github.com/gosodax/sodax-sdks/blob/main/packages/wallet-sdk-react/src/privy)
and [`EvmProvider.tsx`](https://github.com/gosodax/sodax-sdks/blob/main/packages/wallet-sdk-react/src/providers/evm/EvmProvider.tsx).

## Table of contents

1. [Setup](#setup)
2. [Options](#options)
3. [Why `privy()` has to be imported](#why-privy-has-to-be-imported)
4. [Using the Privy user in your app](#using-the-privy-user-in-your-app)
5. [Apps that already use Privy](#apps-that-already-use-privy)
6. [Custom wallet modal](#custom-wallet-modal)
7. [Your own dialogs](#your-own-dialogs)
8. [Sessions, reloads and disconnect](#sessions-reloads-and-disconnect)
9. [Custody and recovery](#custody-and-recovery)
10. [When Privy cannot start](#when-privy-cannot-start)
11. [Availability](#availability)
12. [Chains and RPC](#chains-and-rpc)
13. [Gas sponsorship](#gas-sponsorship)
14. [Leaving Privy](#leaving-privy)
15. [Cost](#cost)
16. [Next.js, bundlers and viem](#nextjs-bundlers-and-viem)

---

## Setup

1. Create an app at [dashboard.privy.io](https://dashboard.privy.io): enable **Email** login and
   **Ethereum embedded wallets**, and add your site's origins to the allowed list. Users and their
   wallets belong to this app. If your site sends a Content-Security-Policy, allow the origins in
   [Privy's CSP guide](https://docs.privy.io/security/implementation-guide/content-security-policy),
   at least `https://auth.privy.io` in `connect-src`, `frame-src` and `child-src`: it serves Privy's
   API and the embedded-wallet iframe.
2. Install Privy next to the SDK — it is an optional peer dependency, version **3.40 or newer**:

   ```bash
   pnpm add @sodax/wallet-sdk-react @privy-io/react-auth
   ```

3. Pass `privy()` as `EVM.privy`:

```tsx
'use client';

import { SodaxWalletProvider, type SodaxWalletConfig } from '@sodax/wallet-sdk-react';
import { privy } from '@sodax/wallet-sdk-react/privy';

const walletConfig: SodaxWalletConfig = {
  EVM: {
    walletConnect: { projectId: process.env.NEXT_PUBLIC_WC_PROJECT_ID ?? '' }, // still works alongside
    privy: privy({ appId: process.env.NEXT_PUBLIC_PRIVY_APP_ID ?? '' }),
  },
};
```

"Email (Privy)" (connector id `privy`) now appears in `useXConnectors({ xChainType: 'EVM' })` next to
MetaMask, Hana and WalletConnect. **No UI changes required.** Calling `privy()` inline is fine:
`SodaxWalletProvider` reads its config once, on first render.

---

## Options

| Option | Default | |
| --- | --- | --- |
| `appId` | — (required) | Your Privy app id. |
| `clientId` | — | Privy app client id, for per-environment settings. |
| `defaultChain` | `ChainKeys.SONIC_MAINNET` | Chain the embedded wallet starts on. Any EVM `ChainKey` of this SDK. |
| `showWalletUIs` | your dashboard setting | Show Privy's own signing confirmation screens. With them on, a transaction returns only after the user closes Privy's success screen — see below. |
| `disconnectBehavior` | `'logout'` | `'logout'` signs the user out on disconnect, so the next connect asks for a new code. `'detach'` keeps the Privy session: reconnecting needs no code until it expires — offer a sign-out of your own (`usePrivy().logout()`) if you choose it. |
| `appearance` | Privy defaults | Theme, logo, accent colour of Privy's login modal. Its wallet list is always empty: other wallets come from the SDK's own list. |
| `legal` | — | Terms and privacy links shown in the login modal. |
| `sponsorGas` | — (no sponsorship) | Chains where your app pays the wallet's gas: a list of EVM `ChainKey`s, or `true` for every chain the SDK can sponsor. See [Gas sponsorship](#gas-sponsorship). |

`privy()` never throws. An empty `appId` (an unset env var in a preview deploy), an unknown `defaultChain`
or a Privy older than 3.40 logs a warning and leaves "Email (Privy)" out — the same way a WalletConnect
config without `projectId` is skipped. The app id is trimmed, so a trailing newline from an env file is
harmless.

The SDK fixes the rest of Privy's configuration: email login only, embedded wallet created on first
login, Privy's own external-wallet connectors off (so it does not start a second WalletConnect or
Coinbase stack next to the SDK's), and **no** MFA or recovery overrides — your dashboard settings for
those apply.

**`showWalletUIs` also decides when a transaction returns.** With Privy's screens on, Privy asks the
user to approve, broadcasts, waits for the receipt, shows a success screen, and resolves the request only
when the user closes that screen ("All done"). So every SDK action that sends a transaction — a swap, a
bridge, an approval — gets its hash only after that click, and your status tracking starts late. With
`showWalletUIs: false` Privy signs without any screen and the hash comes back right after broadcast; your
app's own review step is then the only confirmation the user sees, for transactions and signatures alike.
With `showWalletUIs: false`, build these screens in your app:
- **Review**, before each signature or transaction: what the user signs, the amount and the chain.
- **Pending**, from the click until the send returns. Disable the send button meanwhile.
- **Result**: the hash with an explorer link, or the error. On an unknown outcome
  (`IndeterminateOutcomeError`), tell the user to check the explorer instead of offering a retry.
- **Status**, for a swap or bridge: keep it visible until the SDK reports the intent filled or delivered.

As of Privy 3.40 there is no option that keeps the approval screen but skips the success screen.
On a sponsored chain a send does not return at broadcast, whatever `showWalletUIs` is: it resolves
only once the SDK has read Privy's transaction on chain (see [Gas sponsorship](#gas-sponsorship)). A page closed
before the hash returns can leave a deposit unsubmitted: see
[Sessions, reloads and disconnect](#sessions-reloads-and-disconnect).

---

## Why `privy()` has to be imported

Why not `EVM: { privy: { appId } }`? Bundlers decide what goes into your app only by following
`import`s; they never read config values. The line `import { privy } from '@sodax/wallet-sdk-react/privy'`
is what brings Privy's code in.

- If the SDK loaded Privy by itself, every partner's build would reference `@privy-io/react-auth` — and
  fail with "Module not found" for anyone who has not installed it.
- Making Privy a regular dependency instead would install ~50 extra packages (a second viem, another
  WalletConnect, Stripe, hCaptcha…) for every partner, whether they use email login or not.

`walletConnect: { projectId }` can be plain config only because WalletConnect already ships inside
wagmi.

---

## Using the Privy user in your app

The SDK exposes what every wallet has — address, connection, wallet provider. For Privy-specific data
(the user's email, key export, linking accounts) use Privy's own hooks. The SDK mounts `PrivyProvider`
around your app when `EVM.privy` is set, so they work in any component below `SodaxWalletProvider`:

```tsx
import { useExportWallet, usePrivy } from '@privy-io/react-auth';
import { useXConnection } from '@sodax/wallet-sdk-react';

// Render Privy hooks only while the EVM wallet is the Privy one.
function Account() {
  const connection = useXConnection({ xChainType: 'EVM' });
  return connection?.xConnectorId === 'privy' ? <PrivyAccount /> : null;
}

function PrivyAccount() {
  const { user } = usePrivy();
  const { exportWallet } = useExportWallet();
  return (
    <>
      <span>{user?.email?.address}</span>
      <button onClick={() => exportWallet()}>Export private key</button>
    </>
  );
}
```

- Do not mount a second `PrivyProvider` of your own — use the one the SDK mounts. If your app already has
  one, see [Apps that already use Privy](#apps-that-already-use-privy).
- If you enable `EVM.privy` conditionally (for example from an env var), gate components that call
  Privy hooks on the same condition: outside a `PrivyProvider`, hooks such as `useLogin({ onComplete })`
  throw.
- Calling Privy's `logout()` yourself disconnects the Privy wallet in the SDK too.

---

## Apps that already use Privy

Privy allows one `PrivyProvider` per app, and `EVM.privy` makes the SDK mount it.

**If your app uses Privy only for email login and the embedded wallet**, remove your `PrivyProvider` and
pass the same `appId` and `clientId` to `privy()`, with your modal styling and legal links in its
`appearance` and `legal` options. Your `@privy-io/react-auth` must be 3.40 or newer. The app id is
unchanged, so a user who signs in with the same email keeps the same address. In exchange:

- the SDK's configuration replaces the rest of yours: email login only, Privy's external wallets off, and
  only this SDK's EVM chains — users who signed up with Google, SMS or a wallet cannot sign in that way here;
- Privy hooks work only in components below `SodaxWalletProvider`;
- disconnect signs the user out of Privy, ending any session of your app that relies on it (`disconnectBehavior: 'detach'`
  keeps it).

**If your app needs its own Privy configuration** — other login methods, Privy's external wallets, other
chains, or a Privy session that must outlive a wallet disconnect — leave `EVM.privy` out: the SDK cannot
use a `PrivyProvider` you mount. If both end up mounted, Privy refuses the inner one with
`Multiple PrivyProvider instances found`. With yours above `SodaxWalletProvider`, the inner one is the
SDK's: the SDK catches the error, your app keeps its Privy, and picking "Email (Privy)" fails with that
message.

---

## Custom wallet modal

Privy opens its own login dialog, like WalletConnect opens its QR modal. While it is up — including the
screen where Privy creates a new user's wallet after the code — `useWalletModal` stays in `connecting`. To
avoid two stacked dialogs, render nothing for those connectors:

```typescript
if (modal.state.kind === 'connecting' && ['walletConnect', 'privy'].includes(modal.state.connector.id)) {
  return null; // Privy's / WalletConnect's own dialog owns the screen
}
```

`PRIVY_CONNECTOR_ID` from `@sodax/wallet-sdk-react/privy` is the same `'privy'` string. Closing
Privy's dialog moves the modal to `error` with a user-rejection error; a wrong code, a captcha retry or
a rate limit stays inside Privy's dialog. If Privy does not show its dialog within 5 seconds (its `login()`
only logs a warning while it still holds a signed-in user), the connect fails with
`Opening the Privy login did not complete within 5000 ms` rather than waiting.

---

## Your own dialogs

Privy renders its screens — login, transaction and signature confirmations, MFA prompts — in its own
element (`#privy-dialog`), outside your components. A modal dialog of yours that is open when one of them
appears (a confirm-swap dialog, a wallet sheet) sees a click inside Privy's screen as a click outside
itself, and most dialog libraries close on that — mid-login or mid-transaction. Ignore those clicks:

```tsx
// Radix / shadcn: the same guard works on a Sheet's content.
<DialogContent
  onInteractOutside={event => {
    if (event.target instanceof Element && event.target.closest('#privy-dialog')) event.preventDefault();
  }}
>
```

Or close your dialog before the action starts, if it does not need to show the result.

---

## Sessions, reloads and disconnect

- **Returning users** are reconnected on reload — and after the browser is closed and reopened — without
  a new code, as long as their Privy session is valid. The same email gets the same address **for the
  same `appId`**, unless the user is deleted from your Privy dashboard. Another app with its own `appId`
  gives that email a different address: to share one, both apps use the same `appId` (with both origins
  allowed in the dashboard). Privy's cross-app Global Wallets are not supported by this SDK.
- **Slow start**: on page load the SDK gives the whole Privy restore at most 3 seconds, so other wallets
  are never held back longer. If Privy takes longer, the user shows as disconnected; one click on
  "Email (Privy)" reconnects without a new code.
- **Disconnect signs the user out of Privy** by default, so the next connect asks for a code again — also
  when the user disconnects while the page-load restore is still running, and when a connect fails after
  the code was accepted (another wallet connected first, or the wallet did not load). It also ends any other EVM
  wallet connected in the same session, so nothing can be revived without its own sign-in — this keeps a
  shared device safe (a third-party wallet whose own disconnect stalls past 10 seconds is the exception:
  wagmi keeps it until that disconnect finishes). The disconnect returns at once and the sign-out request
  finishes in the background. Until Privy confirms it — offline, a closed tab, Privy still loading — the
  next "Email (Privy)" connect signs out first, and fails rather than reuse the old session if it cannot.
  With `disconnectBehavior: 'detach'`
  the Privy session stays: the next click on "Email (Privy)" reconnects without a code, and so would
  anyone else using that browser until the session expires or your app signs the user out.
- **Disconnecting while Privy's login is open** — only your own code can, through an SDK disconnect such as
  `useXDisconnect`, since the dialog covers the page — cancels the SDK's connect, but the SDK cannot close Privy's dialog. If the user
  still finishes the code there, Privy is signed in with nothing connected in the SDK, and the next
  "Email (Privy)" connect goes through without a code.
- **Account changes are not followed.** If the Privy session switches to a different wallet, the SDK
  disconnects instead of signing as the new address.
- **The wallet starts on `defaultChain` after every reload.** It does not remember the last chain the
  user picked. The default is Sonic. Set `defaultChain` to your app's home chain (with `sponsorGas`, a
  sponsored chain).
- **Closing the page before a transaction returns.**
  - A swap or bridge submits the deposit's hash to the SODAX backend or relay only after the wallet
    returns it.
  - With Privy's screens on, the hash returns when the user closes the success screen. The deposit is
    usually on chain before that.
  - If the page is closed or reloaded first, the hash is never submitted: no swap and no refund. Sending
    again makes a second deposit.
  - To avoid it, ask users to keep the page open until your app confirms, or set `showWalletUIs: false`.
  - To finish it, submit the deposit's hash with
    [`relayTxAndWaitPacket`](https://github.com/gosodax/sodax-sdks/blob/main/packages/sdk/docs/INTENT_RELAY_API.md#high-level-entry-point-relaytxandwaitpacket).
    From an EVM chain the hash alone relays it. If the transaction also holds another user's deposit, as a
    sponsored one can, the returned packet can be that user's: pass the deposit's `relayData` as `data` if
    you still have it.
  - For a swap, then notify the solver with the hub hash of that packet, or the intent expires unfilled:
    `sodax.swaps.postExecution({ intent_tx_hash: packet.dst_tx_hash })`, or
    `sodax.leverageYield.notifySolver` for a leverage-yield swap. A bridge needs only the relay.
  - To find the hash on a sponsored chain, look in the wallet's token transfers (internal transactions
    for a native token). Privy's bundler sends the transaction, so it is not in the wallet's own
    transactions.

---

## Custody and recovery

A Privy embedded wallet has no password and no seed phrase. On Privy's default TEE execution
environment the wallet is reachable only through the user's Privy login method — for this integration,
their email one-time code — and there is no recovery factor to set: calling `setWalletRecovery()` on a
TEE app throws `unsupported_wallet_type`, so this SDK never calls it. If a user permanently loses access
to that email address, the wallet and everything in it are unrecoverable: Privy states there is no
backdoor and cannot restore the account. Tell your users they can export their private key at any
time, and that linking a second login method (only the user can do it) is the one durable fallback.
Enable wallet MFA — passkey, TOTP or SMS — in your Privy dashboard so that a stolen browser session
cannot sign or export on the user's behalf; Privy renders the MFA prompt itself inside the provider this
SDK mounts.

Signing requests are never timed out by the SDK, so a user who takes time on the MFA prompt is not cut
off.

---

## When Privy cannot start

`PrivyProvider` refuses to start in a few situations, all of them at page load:

- the page is served over plain **http** from any host other than `localhost` / `127.0.0.1` — including a
  LAN address such as `http://192.168.1.20:3000` while testing on a phone;
- the app id is not a Privy app id (for example a client id pasted by mistake);
- another `PrivyProvider` is already mounted above `SodaxWalletProvider` (see
  [Apps that already use Privy](#apps-that-already-use-privy)).

The SDK catches this: your app keeps rendering without Privy, the console shows the cause, and picking
"Email (Privy)" fails with that same message. Privy hooks in your components then behave as outside a
provider (`usePrivy()` returns `ready: false`; callback forms such as `useLogin({ onComplete })` throw), so
render them only while the EVM connection is Privy, as the `Account` example above does. Errors thrown by your own
components, or after Privy has started, are not intercepted — they reach your own error boundaries as usual.

---

## Availability

Every signature is a round trip to Privy's servers, so **while Privy is unreachable, a Privy-connected
user cannot sign** — MetaMask or WalletConnect users on the same page are unaffected. A SODAX action is
often approve-then-intent (two signatures); an outage between them leaves the approval granted and the
intent unsigned. Check [status.privy.io](https://status.privy.io) for per-component uptime; Privy offers
an SLA only on its Enterprise plan.

---

## Chains and RPC

The embedded wallet can use every EVM chain this SDK supports. On a chain that is not sponsored it
estimates gas and broadcasts through the RPC URL you set per chain in `EVM.chains` (or the chain
default) — the same endpoint wagmi reads from — rather than Privy's shared RPC. On a sponsored chain
Privy sends the transaction, and the SDK uses that RPC URL to read it on chain (see
[Gas sponsorship](#gas-sponsorship)).

Seven of those chains are outside Privy's built-in chain list: Sonic (146), LightLink (1890), Kaia
(8217), Redbelly (151), Hedera (295) and Robinhood (4663) are absent, and id 999 there is a Zora
testnet rather than HyperEVM. Consequences on those chains: Privy's transaction scanning does not
resolve, and if Privy's wallet UIs are on, their price line can be wrong (HyperEVM shows another
chain's fiat price).

---

## Gas sponsorship

`sponsorGas` names the chains where your app pays gas for the Privy wallet. Every transaction the wallet
sends on a listed chain is sponsored, including transactions your own code sends through it.

1. Turn it on in the [Privy dashboard](#privy-dashboard).
2. Add the chain to your config:

   ```tsx
   'use client'; // Next.js App Router

   import { ChainKeys } from '@sodax/types';
   import type { SodaxWalletConfig } from '@sodax/wallet-sdk-react';
   import { privy } from '@sodax/wallet-sdk-react/privy';

   export const walletConfig: SodaxWalletConfig = {
     EVM: {
       chains: { [ChainKeys.BASE_MAINNET]: { rpcUrl: 'https://your-base-rpc.example' } },
       privy: privy({
         appId: process.env.NEXT_PUBLIC_PRIVY_APP_ID ?? '',
         sponsorGas: [ChainKeys.BASE_MAINNET],
         defaultChain: ChainKeys.BASE_MAINNET,
         showWalletUIs: false,
       }),
     },
   };
   ```

3. Handle the one outcome that needs care, a send that may have gone out:

   ```ts
   import { findIndeterminateOutcomeError, isSodaxError, isUserRejectedError } from '@sodax/dapp-kit';

   function sendErrorMessage(error: unknown): string | undefined {
     if (isUserRejectedError(error)) return undefined; // the user cancelled
     if (findIndeterminateOutcomeError(error)) {
       return 'This may have been sent. Check your wallet on the block explorer before trying again.';
     }
     // The deposit was broadcast: track `error.context.srcTxHash` instead of sending again.
     if (isSodaxError(error) && error.context?.srcTxHash) {
       return 'This was sent but is not finished yet. Check its status before trying again.';
     }
     return 'The transaction failed.';
   }
   ```

   With `@sodax/sdk` only, a cancel is `isSodaxError(error) && error.code === 'USER_REJECTED'`. For a
   transaction your own code sends through the wallet, it is an error with code 4001.

   `useSwapLifecycle` does this for swaps: such a swap stays `pending`, not `failed`, until you call `reset()`.

Swaps, bridges and the other SDK calls stay the same. The rest of this section is the detail:

- `sponsorGas: [ChainKeys.BASE_MAINNET]` sponsors the chains you list.
- `sponsorGas: true` sponsors every chain in `PRIVY_SPONSORABLE_CHAIN_KEYS`, the SDK's list of sponsorable
  chains. A later SDK version can add chains to that list, and a send on a chain you have not enabled in the
  Privy dashboard ends as an unknown outcome. List the chains yourself, or check the list when you upgrade.
- Leaving it out, or an empty array, sponsors nothing. The wallet behaves as before.
- Set `defaultChain` to a sponsored chain as well. The wallet starts there after every reload.
- Prefer `showWalletUIs: false`, with your own review and status screens ([Options](#options)). With
  Privy's screens on, a sponsored send returns only after the user closes Privy's success screen, and if
  Privy cannot read the transaction's receipt, its screen offers a retry that sends the transaction again. So
  with those screens on, or `showWalletUIs` unset, a refusal by Privy is reported as an unknown outcome.

### Privy dashboard

On [Privy's gas sponsorship setup](https://docs.privy.io/wallets/gas-and-asset-management/gas/setup):

1. Use TEE execution.
2. On the Fee sponsorship page, turn on "Sponsor gas fees".
3. Under "Supported chains", select each chain you sponsor. With `true`, select every chain in
   `PRIVY_SPONSORABLE_CHAIN_KEYS`.
4. Turn on "Allow transactions from the client".

If your first sponsored send ends as an unknown outcome (`IndeterminateOutcomeError`, below), check these four
settings first: Privy documents no error code for a chain that is not selected, so the SDK cannot tell it from a
send that went out. Privy's own message is in the error's `cause`.

`PRIVY_SPONSORABLE_CHAIN_KEYS` is exported from `@sodax/wallet-sdk-react/privy`.

### Which chains

The chains Privy can sponsor are in the "Supported networks" list, "App pays" tab, of
[Privy's gas overview](https://docs.privy.io/wallets/gas-and-asset-management/gas/overview#supported-networks)
(checked 2026-12-18). The SDK sponsors only the chains of that list that SODAX settles through its intent
relay; `PRIVY_SPONSORABLE_CHAIN_KEYS` is that list. A chain you list that the SDK does not sponsor is dropped with a console warning, and `privy()`
still returns the Privy wallet. This includes chains that SODAX settles through its MPC relay, even when
Privy sponsors them. On every chain that is not sponsored, the wallet still needs its own gas.

### Outcomes and errors

`PrivySponsoredTransactionError` comes from `@sodax/wallet-sdk-react/privy` and carries `txHash` when there
is one. `IndeterminateOutcomeError` comes from `@sodax/types`.

- The user cancels in Privy's screen: the same user-rejection error as without sponsorship. If that screen was
  already showing an error of Privy's, closing it can end as an unknown outcome instead.
- A sponsored send fails: `PrivySponsoredTransactionError`, with `txHash` when the operation reached the
  chain. It is never resent as a transaction the user pays for.
- The transaction ran but was not sponsored, so the wallet paid the gas: the send resolves with its hash,
  and the SDK logs a console warning.
- Privy refuses to broadcast, with `showWalletUIs: false`: `PrivySponsoredTransactionError`, nothing sent. The
  message names Privy's [error code](https://docs.privy.io/basics/troubleshooting/error-handling/api-errors),
  and Privy's error, with its reason, is the `cause`. With any other `showWalletUIs` it is an unknown outcome
  with the same `cause`, since Privy's screen can retry a send.
  - `transaction_broadcast_failure`: for example, the call reverts in Privy's simulation.
  - `insufficient_funds`: your app's gas credits ran out, or the wallet cannot cover the value it sends.
  - `policy_violation`: a policy on the wallet blocks the transaction.
  - `no_valid_user_session_keys`, `user_session_keys_expired`: the user has to log in again.
- The wallet is not a TEE wallet: `PrivySponsoredTransactionError` before anything is sent. Turn on TEE
  execution in the dashboard; existing non-TEE wallets follow Privy's
  [TEE wallet migration guide](https://docs.privy.io/recipes/tee-wallet-migration-guide).
- The wallet disconnects, logs out or switches wallets before Privy is asked to send: nothing is sent,
  with `disconnectBehavior: 'detach'` too. The error is viem's `ProviderDisconnectedError` when the
  wallet's session ended or was replaced by a new connect, or `PrivySponsoredTransactionError` when the
  Privy user no longer has the sending wallet. A new wallet object from Privy for the same connection does
  not end the send. Switching the app to another wagmi connector does not end the Privy session, so it
  does not cancel a sponsored send already requested from the Privy wallet.
- The outcome is unknown: `IndeterminateOutcomeError`. Check the wallet on the block explorer before you
  send again. It is raised when Privy returns no transaction hash, or when the transaction it names does
  not show this send's operation within 60 seconds. When the transaction is not found in that time, the
  message names Privy's hash; when `@sodax/wallet-sdk-core` wraps the error, look for it in the `cause` chain.
  In the other cases a hash Privy returned is named only in the `cause` message. The error never sets
  `txHash`, because the transaction can also hold other users' operations.
  - A public RPC that rate-limits the SDK's reads can end a send this way. Set your own RPC for each
    sponsored chain.
  - If Privy's bundler replaces the transaction after Privy returned its hash, that hash never gets a
    receipt, so the send ends this way while the replacement may still land.
  - A deposit that did land is not submitted for you. Finish it with its hash, as after a
    [page closed too early](#sessions-reloads-and-disconnect).
- Another sponsored send from the wallet on the chain is still pending: `IndeterminateOutcomeError` with
  no hash, its `cause` a `PrivySponsoredTransactionError`. This request sent nothing, but the other send
  may still land, so check the explorer before you send again. Being an unknown outcome, dapp-kit's
  mutation `retry` does not repeat it.
- These errors arrive wrapped, so a top-level `instanceof` misses them. `findIndeterminateOutcomeError(error)`,
  exported by `@sodax/types`, `@sodax/sdk` and `@sodax/dapp-kit`, finds the unknown outcome in the `cause`
  chain. Refusals and failures
  that `@sodax/wallet-sdk-react` raises on a sponsored send carry code -32003, so they arrive wrapped
  first in viem's `TransactionRejectedRpcError`, then in `@sodax/sdk`'s error. A user cancel keeps code 4001 and a
  disconnect keeps 4900 (`ProviderDisconnectedError`).
  On the SDK's path, `@sodax/wallet-sdk-core` takes an `IndeterminateOutcomeError` out of viem's wrapper
  and rethrows it, though the SDK's error may still hold it as its `cause`. viem never retries code
  -32003, so a direct `walletClient.request` does not send twice either.
- An unknown outcome during an approve has no hash in the SDK error's context; it may sit deeper in the
  `cause` chain. Check the wallet's recent transactions on the block explorer.

### What changes in a send

- Gas, fee and nonce fields in a transaction are ignored. `input`, `authorizationList` and blob transactions
  (`blobs` or `maxFeePerBlobGas`) are rejected before anything is sent; use `data`.
- The SDK reads a send's params after it reads the wallet's chain, so do not change them once requested.
- With `sponsorGas` set, a send whose `chainId` is not the wallet's chain is refused before anything is
  sent, on every chain. Switch the wallet's chain first; viem's clients do not send such a request.
- On a sponsored chain the wallet does not batch: swap and bridge send one transaction per step. When an
  allowance is needed the SDK sends two transactions, approve and then deposit; otherwise one. A token
  that needs its allowance reset to 0 first (as USDT does) adds one more transaction.
- A sponsored send resolves once the transaction is on chain, not at broadcast. The SDK reads the receipt
  of the transaction hash Privy returns through the chain's RPC, and resolves when the receipt holds this
  send's operation, matched by its call, so other operations of the same wallet do not confuse it. If Privy
  moves the wallet to an account format the SDK cannot read, the send still resolves when the transaction
  holds one new operation of the wallet. That
  RPC is the one you set for the chain in `EVM.chains` (or the chain default). It must serve that chain:
  an RPC of another network makes every sponsored send on the chain fail before anything is sent, and so
  does an RPC that does not return the latest block within 10 seconds.
- One transaction can hold several users' operations, so two users can get the same hash. For a swap, a
  bridge or a leverage-yield deposit or withdraw, the SDK checks the result against the user's own deposit
  data. If the backend's answer includes the relay packet and it is another user's, the SDK finishes the
  action through the relay. A status lookup by source hash alone can show another user's result: for a swap or a
  leverage-yield swap, also pass the hub hash the action returned (`intentDeliveryInfo.dstTxHash`) as `dstTxHash`
  to `getDetailedStatus`, `useDetailedStatus` or `useLeverageYieldDetailedStatus`. `useSwapLifecycle` does this
  for you. After a timeout there is no hub hash yet, so the status can still be another user's. The bridge status
  takes no hub hash: rely on the result `bridge()` returned. Keep the page open until the action finishes.
- One sponsored send at a time per wallet and chain: a send on a chain where another sponsored send from
  the wallet is still pending sends nothing and ends as an unknown outcome (above). The limit holds when
  Privy replaces the wallet object and when wagmi reconnects a wallet that is still connected; a disconnect
  followed by a new connect starts clear. The same call sent at the same time from another tab, or again
  after a disconnect and connect, can end as an unknown outcome.
- Beyond that refusal the SDK does not de-duplicate a user's repeated requests: a send requested after the
  previous one has ended is sent. Disable your send button while a send is pending.
- If the wallet's chain changes while a send is being started, the send follows the chain the SDK reads,
  as with any wallet; do not switch chains while sending.
- A page reload during a sponsored send loses its result. There is no automatic recovery: see
  [Sessions, reloads and disconnect](#sessions-reloads-and-disconnect) before you send again.

### Cost and abuse

Your app pays the gas, on top of Privy's per-signature billing. On mainnets a prepaid Privy account needs
a saved payment method. Any logged-in user can spend your sponsorship credits on any transaction on the
sponsored chains: Privy rate-limits client transactions
([gas sponsorship security](https://docs.privy.io/wallets/gas-and-asset-management/gas/security)), and the SDK has no contract
allowlist.

The behaviour above is pinned by
[`sponsoredSend.test.ts`](https://github.com/gosodax/sodax-sdks/blob/main/packages/wallet-sdk-react/src/privy/sponsorship/sponsoredSend.test.ts),
[`deferredProvider.test.ts`](https://github.com/gosodax/sodax-sdks/blob/main/packages/wallet-sdk-react/src/privy/deferredProvider.test.ts),
[`privyConnector.test.ts`](https://github.com/gosodax/sodax-sdks/blob/main/packages/wallet-sdk-react/src/privy/privyConnector.test.ts),
[`PrivyBridge.test.tsx`](https://github.com/gosodax/sodax-sdks/blob/main/packages/wallet-sdk-react/src/privy/PrivyBridge.test.tsx)
and [`sponsorGas.test.ts`](https://github.com/gosodax/sodax-sdks/blob/main/packages/wallet-sdk-react/src/privy/sponsorship/sponsorGas.test.ts).

---

## Leaving Privy

Addresses are bound to your Privy `appId`; there is no automatic transfer to another app or provider.
The way out is user-driven key export, which requires the user to still log in to the app that holds
the wallet. Removing `EVM.privy` without a migration window therefore strands those users' funds until
they export — announce it and keep export reachable first.

---

## Cost

Privy bills the `appId` owner, metered per signing request; one SODAX action can take several
signatures. See [privy.io/pricing](https://www.privy.io/pricing) for current tiers. With `sponsorGas`
your app also pays the gas on the sponsored chains ([Gas sponsorship](#gas-sponsorship)).

---

## Next.js, bundlers and viem

- **Next.js App Router**: build `SodaxWalletConfig` in a `'use client'` providers file. The value
  `privy()` returns is tied to the copy of the SDK running in the browser, so React refuses to pass it
  from a Server Component (an error, not a silently missing wallet). Keep `layout.tsx` server-side and Privy-free.
  Verified with Next 16 under both Turbopack and `--webpack`.
- **webpack** prints warnings, not errors, for Privy's optional Solana peer
  (`Can't resolve '@farcaster/mini-app-solana'`) and a "Critical dependency" in `ox`'s Tempo code. Both
  are harmless for EVM-only use.
- **npm / yarn**: Privy depends on viem 2.56 internally and needs your top-level `viem` to be **2.44 or
  newer**; with an older hoisted viem, importing Privy fails with `does not provide an export named
  'tempoModerato'`. pnpm's isolated layout is not affected.
- **Monorepos**: make sure your app and the SDK resolve the same copy of `@privy-io/react-auth` (with
  Vite, `resolve.dedupe: ['@privy-io/react-auth']`). Two copies means `usePrivy()` reads a different
  context than the provider the SDK mounted.
