/**
 * Local dev wallet for the demo: a JSON-RPC server on 127.0.0.1 that holds the dev key and signs for
 * the demo's localhost origin only. The page-side wallet (src/lib/dev-wallet) forwards to it.
 *
 *   pnpm dev-wallet               key from ~/.config/sodax/dev-wallet.env (or SODAX_DEV_WALLET_ENV_FILE)
 *   pnpm dev-wallet --ephemeral   throwaway in-memory key, for runs that move no funds
 */
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { createPublicClient, createWalletClient, http as httpTransport, InternalRpcError, ParseRpcError } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { createAuditLog } from './audit.mjs';
import { loadConfig } from './config.mjs';
import { createDevWalletHandler, REFUSED } from './handler.mjs';

const MAX_BODY_BYTES = 1_000_000;

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', chunk => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) reject(new Error('Request body too large'));
      else chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch (error) {
        reject(error);
      }
    });
    req.on('error', reject);
  });
}

/**
 * Serves `handle` on `port`, answering only requests whose Origin is in `origins` and whose Host is
 * this loopback port (so a DNS-rebinding page cannot reach it).
 */
export function createDevWalletServer({ handle, origins, port, audit }) {
  const allowedHosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`]);

  return http.createServer(async (req, res) => {
    const origin = req.headers.origin;
    const originAllowed = Boolean(origin) && origins.includes(origin);
    const send = (status, body) => {
      const headers = { 'content-type': 'application/json' };
      if (originAllowed) {
        Object.assign(headers, {
          'access-control-allow-origin': origin,
          'access-control-allow-methods': 'POST',
          'access-control-allow-headers': 'content-type',
          vary: 'origin',
        });
      }
      res.writeHead(status, headers);
      res.end(body === undefined ? undefined : JSON.stringify(body));
    };

    if (!allowedHosts.has(req.headers.host ?? ''))
      return send(403, { error: { code: REFUSED, message: 'Host not allowed' } });
    // Readiness probe for tooling; it carries no data and signs nothing, so it is not audited.
    if (req.method === 'GET' && req.url === '/health') return send(200, { ok: true });
    if (!originAllowed) {
      audit.record({ origin: origin ?? null, method: null, outcome: 'refused', reason: 'origin or host not allowed' });
      return send(403, { error: { code: REFUSED, message: 'Dev wallet refused: origin not allowed' } });
    }
    if (req.method === 'OPTIONS') return send(204);
    if (req.method !== 'POST') return send(405, { error: { code: REFUSED, message: 'POST only' } });

    let request;
    try {
      request = await readJson(req);
    } catch {
      return send(400, { error: { code: ParseRpcError.code, message: 'Invalid JSON body' } });
    }
    try {
      const result = await handle({ ...request, origin });
      return send(200, { id: request.id, result });
    } catch (error) {
      const code = error?.code ?? InternalRpcError.code;
      return send(200, { id: request.id, error: { code, message: error?.shortMessage ?? error?.message ?? 'Error' } });
    }
  });
}

/** Builds viem clients for each allowed chain. */
function createChainClients(account, chains) {
  return new Map(
    chains.map(({ chainId, chain, maxValueWei, rpcUrl }) => {
      const transport = httpTransport(rpcUrl);
      return [
        chainId,
        {
          maxValueWei,
          publicClient: createPublicClient({ chain, transport }),
          walletClient: createWalletClient({ account, chain, transport }),
        },
      ];
    }),
  );
}

function main() {
  const ephemeral = process.argv.includes('--ephemeral');
  const config = loadConfig(process.env, { ephemeral });
  const account = privateKeyToAccount(config.privateKey);
  const audit = createAuditLog(config.auditLogPath);
  const handle = createDevWalletHandler({ account, chains: createChainClients(account, config.chains), audit });
  const server = createDevWalletServer({ handle, origins: config.origins, port: config.port, audit });

  server.listen(config.port, '127.0.0.1', () => {
    console.log(`SODAX dev wallet ${ephemeral ? '(ephemeral key) ' : ''}listening on http://127.0.0.1:${config.port}`);
    console.log(`  address: ${account.address}`);
    console.log(`  origins: ${config.origins.join(', ')}`);
    for (const c of config.chains) console.log(`  chain ${c.chainId} (${c.chain.name}), cap ${c.maxValueWei} wei`);
    console.log(`  audit log: ${config.auditLogPath}`);
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
