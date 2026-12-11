import fs from 'node:fs';
import path from 'node:path';
import { stringify } from 'viem';

/** Appends one JSON line per signed or refused request to `filePath`. Records never carry the key. */
export function createAuditLog(filePath) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  return {
    record(entry) {
      const line = stringify({ time: new Date().toISOString(), ...entry });
      fs.appendFileSync(filePath, `${line}\n`, { mode: 0o600 });
    },
  };
}
