import type { Address, SpokeChainKey } from '@sodax/types';
import type { ConfigService } from '../../shared/config/ConfigService.js';
import { isHubChainKeyType } from '../../shared/guards.js';

/** Who pulls an intent deposit on the hub: the intents contract. A spoke knows its own spender, so it is told none. */
export function intentDepositSpender(config: ConfigService, srcChainKey: SpokeChainKey): Address | undefined {
  return isHubChainKeyType(srcChainKey) ? config.solver.intentsContract : undefined;
}
