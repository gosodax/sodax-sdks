# Manual backend submit-tx

`sodax.swaps.swap()` already does this internally: it creates the intent, hands it to the API-keyed backend submit-tx, and polls to a terminal status. That backend is the **only** completion path for an intent-relay source — `swap()` has no client-side relay fallback, and a backend non-success returns `EXECUTION_FAILED` (`UNKNOWN` on a throw) with `context.srcTxHash`. Prefer `swap()` unless the consumer must own each step (a bot that persists every transition, a backend with its own signing boundary, a UI that reports phases).

This recipe applies to intent-relay sources. MPC-relay sources skip backend submit-tx and settle client-side. Resume an MPC deposit with its existing hash using the recovery steps in the swap feature guide.

When they do own the steps, reproduce what `swap()` does. The orchestration helpers behind it are package-internal — `SwapService.submitTx` is private, and the attempt budget and poll loop are not exported — so the loop is hand-written from the public pieces below.

Bindings shared by every step below:

```ts
import type { IEvmWalletProvider, SpokeChainKey } from '@sodax/sdk';

declare const evmWallet: IEvmWalletProvider;
declare const srcChainKey: SpokeChainKey;   // === params.srcChainKey
declare const timeoutMs: number;            // backend attempt budget, e.g. DEFAULT_RELAY_TX_TIMEOUT
```

## 1. Create the intent, keep all three values

```ts
const created = await sodax.swaps.createIntent({ params, walletProvider: evmWallet });
if (!created.ok) return created;

const { tx: spokeTxHash, intent, relayData } = created.value;
```

## 2. Build the request

```ts
import type { SubmitTxRequestV2 } from '@sodax/sdk';

const request: SubmitTxRequestV2 = {
  txHash: spokeTxHash as string,
  srcChainKey: params.srcChainKey,
  walletAddress: params.srcAddress,   // the SOURCE address that signed, not the destination
  intent,                             // passes straight through from createIntent
  relayData: relayData.payload,       // the hex STRING, not the { address, payload } object
};
```

Persist `request` **before** submitting. Re-submitting the same `(txHash, srcChainKey)` is idempotent (`data.status: 'duplicate'`); never sign a second deposit to recover.

`request.intent` carries `bigint` fields (`intentId`, `inputAmount`, `minOutputAmount`, `deadline`, `srcChain`, `dstChain`), so plain `JSON.stringify(request)` THROWS — in the exact crash window this step exists to survive. Serialize them, and coerce them back on resume:

```ts
const serialized = JSON.stringify(request, (_k, v) => (typeof v === 'bigint' ? v.toString() : v));
```

Passing `intent` straight to `submitTx` still needs no conversion — the wire client serializes internally. Only your own storage does.

## 3. Open the attempt budget, then submit

The attempt starts **before** the POST — the submit draws on the same budget as the poll, so a stalled POST costs the attempt instead of silently extending it. Cap every request at the budget left, never above the service's own timeout. The submit sends the `apiKey` configured on `new Sodax({ apiKey })`; pass `{ apiKey }` in the per-call config to override it.

```ts
const serviceTimeoutMs = sodax.api.swaps.getTimeout();
const attemptDeadline = Date.now() + timeoutMs;

const remaining = () => Math.max(0, attemptDeadline - Date.now());
const requestTimeout = (): number | null => {
  const capped = Math.min(remaining(), serviceTimeoutMs);
  return capped > 0 ? capped : null;   // null → issue no request at all
};

const submitBudget = requestTimeout();
if (submitBudget === null) return fail(new Error('no budget left for the backend attempt'));

const submitted = await sodax.api.swaps.submitTx(request, { timeout: submitBudget });

// Two distinct arms — the reason lives in a different place on each.
if (!submitted.ok) return fail(submitted.error);   // transport: submitted.error.code
if (!submitted.value.success) return fail(new Error(submitted.value.data.message));   // 200, not queued
```

Do **not** call `verifyTxHash` before this. The backend verifies itself, so a client-side confirmation wait only delays every backend success.

## 4. Poll until `solved`

Same budget, same cap per request, and no sleep the attempt cannot outlast.

```ts
import { isAuthFailure } from '@sodax/sdk';
import type { Result, SubmitTxStatusQueryV2, SwapResponse } from '@sodax/sdk';

const query: SubmitTxStatusQueryV2 = { txHash: spokeTxHash as string, srcChainKey };
const intervalMs = 1_000;

for (let budget = requestTimeout(); budget !== null; budget = requestTimeout()) {
  const snapshot = await sodax.api.swaps.getSubmitTxStatus(query, { timeout: budget });

  if (snapshot.ok) {
    const { status, result, abandonedAt } = snapshot.value.data;
    // Terminal success needs BOTH fields.
    if (status === 'solved' && result?.dstIntentTxHash && result.intent_hash) {
      const value: SwapResponse = {
        solverExecutionResponse: { answer: 'OK', intent_hash: result.intent_hash as `0x${string}` },
        intent,
        intentDeliveryInfo: {
          srcChainKey,
          srcTxHash: spokeTxHash as string,
          srcAddress: params.srcAddress,
          dstChainKey: params.dstChainKey,
          dstTxHash: result.dstIntentTxHash,
          dstAddress: params.dstAddress,
        },
      };
      return { ok: true, value } satisfies Result<SwapResponse>;
    }
    if (status === 'failed' || abandonedAt) break;          // terminal failure
    // pending | relaying | relayed | posting_execution | posted_execution → keep polling
  } else if (isAuthFailure(snapshot.error)) {
    break;   // a rejected API key cannot become success by waiting
  }

  if (remaining() <= intervalMs) break;
  await new Promise(r => setTimeout(r, intervalMs));
}

return fail(new Error('backend submit-tx did not reach solved'));   // every exit other than `solved`
```

## 5. Failure — return the source tx, keep reading status

Mirror `swap()`: a non-success is a failure result, not a cue to relay client-side. The source tx is already broadcast and the backend keeps processing at its own pace after the poll gives up, so carry `srcTxHash` and let the caller read the status from it instead of retrying the swap.

```ts
import { executionFailed } from '@sodax/sdk';
import type { Result, SwapResponse } from '@sodax/sdk';

function fail(cause: unknown): Result<SwapResponse> {
  return {
    ok: false,
    error: executionFailed('swap', cause, {
      action: 'swap',
      srcChainKey,
      dstChainKey: params.dstChainKey,
      srcTxHash: spokeTxHash as string,
    }),
  };
}
```

## Rules

- **Never sign a second deposit to recover.** Re-submit the persisted `request` (idempotent on `(txHash, srcChainKey)`) or read status; a new `createIntent` moves funds again.
- **A rejected key is terminal.** A `401` / `403` (`isAuthFailure`) will not turn into success by polling or re-submitting; fix the key, then re-submit the persisted `request`.
- **Solana / Bitcoin need the exact `relayData` bytes** — those deposits commit only a hash of the payload on-chain. If the runtime value is gone, recover it with `sodax.swaps.getIntentSubmitTxExtraData({ txHash })`, where `txHash` is the **hub-chain** tx hash (it reads the intent off the hub) — not the source-chain `spokeTxHash` used elsewhere here. From an `Intent` you already hold, `sodax.swaps.reconstructRelayData(intent)` derives the same bytes offline.
- **Read status with `getDetailedStatus`**, which routes between the backend record and the solver.
- There is no opt-out: `swaps.useBackendSubmitTx` was removed, and `swap()` always completes an intent-relay source through the backend.

---

## Cross-references

- [`README.md`](README.md) — recipe index.
- [`../features/swap.md`](../features/swap.md) — `SwapService` surface, action params, error codes.
- [`result-and-errors.md`](result-and-errors.md) — branching on `result.ok` and `(feature, code)`.
- [`backend-server-init.md`](backend-server-init.md) — bot / partner-backend setup around this flow.
