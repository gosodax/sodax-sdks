import fs from 'node:fs';
import { E2E_AUDIT_LOG } from './paths';

/** Starts each default run with an empty audit log, so the spec can assert it sent nothing. */
export default function globalSetup(): void {
  fs.rmSync(E2E_AUDIT_LOG, { force: true });
}
