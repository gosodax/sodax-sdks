import fs from 'node:fs';
import path from 'node:path';

export const KEY_ENV = 'SODAX_DEV_WALLET_PRIVATE_KEY';

function filesUnder(target) {
  if (!fs.existsSync(target)) return [];
  if (fs.statSync(target).isFile()) return [target];
  return fs
    .readdirSync(target, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile())
    .map(entry => path.join(entry.parentPath, entry.name));
}

/** Files under `targets` that contain any of `needles` (case-insensitive). */
export function findFilesContaining(targets, needles) {
  const lowered = needles.map(n => n.toLowerCase());
  return targets.flatMap(filesUnder).filter(file => {
    const text = fs.readFileSync(file, 'latin1').toLowerCase();
    return lowered.some(n => text.includes(n));
  });
}

/** Search string for a private key: its bare hex, which also matches the `0x` form. */
export const keyNeedle = privateKey => privateKey.replace(/^0x/i, '');
