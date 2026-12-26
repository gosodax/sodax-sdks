import { estimateSwapSpeedTier } from '@sodax/sdk/features/swaps';

// One helper of a feature the app does not list: the bundle holds the helper and not the feature's service.
const token = { chainKey: 'sonic', vault: '0x0000000000000000000000000000000000000001' };

globalThis.fixture = {
  started: estimateSwapSpeedTier({ srcToken: token, dstToken: token }, () => true).tier === 'fast',
};
