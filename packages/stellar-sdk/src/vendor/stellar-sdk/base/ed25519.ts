// SODAX: upstream sets the SHA-512 hash in top-level statements, which bundlers cannot drop when unused.
import * as noble from "@noble/ed25519";
import { sha512 } from "@noble/hashes/sha2.js";

function withSha512(): typeof noble {
  noble.hashes.sha512 = message => Uint8Array.from(sha512(message));
  return noble;
}

export const ed = withSha512();
