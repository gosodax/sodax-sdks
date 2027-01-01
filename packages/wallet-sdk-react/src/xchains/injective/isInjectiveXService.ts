import type { Wallet } from '@sodax/injective-sdk/wallet';
import type { XService } from '@/core/index.js';
import type { InjectiveXService } from './InjectiveXService.js';

// Types only, so a hook that asks about Injective does not bring its wallet code into the app.

export const INJECTIVE_METAMASK: Wallet = 'metamask';

export const isInjectiveXService = (service: XService | undefined): service is InjectiveXService =>
  service?.xChainType === 'INJECTIVE';
