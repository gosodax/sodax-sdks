import os from 'node:os';
import path from 'node:path';

/** Audit log of the ephemeral signer a default run starts; the spend run keeps the shared one. */
export const E2E_AUDIT_LOG = path.join(os.tmpdir(), 'sodax-dev-wallet-e2e-audit.jsonl');
