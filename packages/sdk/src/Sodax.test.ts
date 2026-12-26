/** The facade is only wiring, so every collaborator is faked and its constructor arguments are asserted. */
import { describe, expect, it, beforeEach, vi } from 'vitest';
import { sodaxConfig, type Result, type SodaxConfig } from '@sodax/types';
import { invariant } from './shared/utils/tiny-invariant.js';

const helpers = vi.hoisted(() => {
  const captured = {
    backendApi: [] as unknown[],
    config: [] as unknown[],
    evmHub: [] as unknown[],
    spoke: [] as unknown[],
    swap: [] as unknown[],
    moneyMarket: [] as unknown[],
    dex: [] as unknown[],
    migration: [] as unknown[],
    bridge: [] as unknown[],
    staking: [] as unknown[],
    partner: [] as unknown[],
    recovery: [] as unknown[],
    configInitialize: vi.fn(),
  };

  // Records constructor arguments in `sink`; `__type` identifies the instance without the class import.
  function makeFakeService(typeName: string, sink: unknown[]) {
    return class FakeService {
      public readonly __args: unknown;
      public readonly __type: string = typeName;
      constructor(args: unknown) {
        this.__args = args;
        sink.push(args);
      }
    };
  }

  return { captured, makeFakeService };
});

vi.mock('./backendApi/BackendApiService.js', () => ({
  BackendApiService: helpers.makeFakeService('BackendApiService', helpers.captured.backendApi),
}));

vi.mock('./shared/config/index.js', () => ({
  // ConfigService also exposes an `initialize` instance method that Sodax.initialize() delegates
  // to — bind it to the hoisted vi.fn so per-test `mockResolvedValueOnce` calls take effect.
  ConfigService: class FakeConfigService {
    public readonly __args: unknown;
    public readonly __type = 'ConfigService';
    public readonly initialize = helpers.captured.configInitialize;
    constructor(args: unknown) {
      this.__args = args;
      helpers.captured.config.push(args);
    }
  },
}));

vi.mock('./shared/entities/EvmHubProvider.js', () => ({
  EvmHubProvider: helpers.makeFakeService('EvmHubProvider', helpers.captured.evmHub),
}));

vi.mock('./shared/services/spoke/SpokeService.js', () => ({
  SpokeService: helpers.makeFakeService('SpokeService', helpers.captured.spoke),
}));

vi.mock('./features/swaps/SwapService.js', () => ({
  SwapService: helpers.makeFakeService('SwapService', helpers.captured.swap),
}));

vi.mock('./features/moneyMarket/MoneyMarketService.js', () => ({
  MoneyMarketService: helpers.makeFakeService('MoneyMarketService', helpers.captured.moneyMarket),
}));

vi.mock('./features/dex/DexService.js', () => ({
  DexService: helpers.makeFakeService('DexService', helpers.captured.dex),
}));

vi.mock('./features/migration/MigrationService.js', () => ({
  MigrationService: helpers.makeFakeService('MigrationService', helpers.captured.migration),
}));

vi.mock('./features/bridge/BridgeService.js', () => ({
  BridgeService: helpers.makeFakeService('BridgeService', helpers.captured.bridge),
}));

vi.mock('./features/staking/StakingService.js', () => ({
  StakingService: helpers.makeFakeService('StakingService', helpers.captured.staking),
}));

vi.mock('./features/partners/PartnerService.js', () => ({
  PartnerService: helpers.makeFakeService('PartnerService', helpers.captured.partner),
}));

vi.mock('./features/recovery/RecoveryService.js', () => ({
  RecoveryService: helpers.makeFakeService('RecoveryService', helpers.captured.recovery),
}));

import { Sodax } from './Sodax.js';
import { chains, features } from './all.js';

// Truncated in place, because the hoisted mock factories already hold these array references.

const SINK_KEYS = [
  'backendApi',
  'config',
  'evmHub',
  'spoke',
  'swap',
  'moneyMarket',
  'dex',
  'migration',
  'bridge',
  'staking',
  'partner',
  'recovery',
] as const satisfies readonly (keyof typeof helpers.captured)[];

beforeEach(() => {
  for (const key of SINK_KEYS) {
    (helpers.captured[key] as unknown[]).length = 0;
  }
  helpers.captured.configInitialize.mockReset();
});

type FakeInstance = { readonly __type: string; readonly __args: unknown };

describe('Sodax constructor — instanceConfig', () => {
  it('uses the imported sodaxConfig reference as-is when no option and no entry sets anything', () => {
    // Referential identity — the falsy branch of the ternary returns the imported default
    // directly, no clone. Mutation `config ? deepMerge(...) : deepMerge(...)` would break this.
    expect(new Sodax({ chains, features }).instanceConfig).toBe(sodaxConfig);
  });
});

describe('Sodax constructor — dependency wiring', () => {
  it('wires BackendApiService, ConfigService, EvmHubProvider and SpokeService to the Sodax-owned instances', () => {
    const sodax = new Sodax({ chains, features });
    // Sodax passes the post-merge `instanceConfig.api` (referentially `sodaxConfig.api` without overrides).
    expect(helpers.captured.backendApi).toHaveLength(1);
    expect(helpers.captured.backendApi[0]).toBe(sodax.instanceConfig.api);

    expect(helpers.captured.config).toHaveLength(1);
    const configArgs = helpers.captured.config[0] as { api: unknown; config: unknown; userConfig: unknown };
    expect(configArgs.api).toBe(sodax.backendApi);
    expect(configArgs.config).toBe(sodax.instanceConfig);
    // No override was passed → userConfig must be undefined so initialize() uses dynamic config as-is.
    expect(configArgs.userConfig).toBeUndefined();

    expect(helpers.captured.evmHub).toHaveLength(1);
    expect((helpers.captured.evmHub[0] as { config: unknown }).config).toBe(sodax.config);

    expect(helpers.captured.spoke).toHaveLength(1);
    const spokeArgs = helpers.captured.spoke[0] as { config: unknown; hubProvider: unknown };
    expect(spokeArgs.config).toBe(sodax.config);
    expect(spokeArgs.hubProvider).toBe(sodax.hubProvider);
  });

  // The downstream services all take the same { config, hubProvider, spoke } triple. Each is checked
  // independently — a mutation that drops one field on one service but not another is caught.
  const TRIPLE_SERVICES = [
    ['swap', 'swaps'],
    ['moneyMarket', 'moneyMarket'],
    ['dex', 'dex'],
    ['migration', 'migration'],
    ['bridge', 'bridge'],
    ['staking', 'staking'],
    ['partner', 'partners'],
    ['recovery', 'recovery'],
  ] as const;

  it('every feature service receives the ONE shared { config, hubProvider, spoke } and lands on its own field', () => {
    const sodax = new Sodax({ chains, features });
    for (const [sinkKey, fieldName] of TRIPLE_SERVICES) {
      const sink = helpers.captured[sinkKey];
      expect(sink, sinkKey).toHaveLength(1);
      const args = sink[0] as { config: unknown; hubProvider: unknown; spoke: unknown };
      expect(args.config, sinkKey).toBe(sodax.config);
      expect(args.hubProvider, sinkKey).toBe(sodax.hubProvider);
      expect(args.spoke, sinkKey).toBe(sodax.spoke);
      // Pins the field-name → sink-name mapping so swapped `this.x = new Y(...)` lines get caught.
      expect((sodax as unknown as Record<string, FakeInstance>)[fieldName]?.__args, sinkKey).toBe(args);
    }
  });
});

describe('Sodax constructor — config override propagates downstream', () => {
  it('a partial { api: { timeout } } override reaches BackendApiService and the ConfigService-stored config', () => {
    const customTimeout = 12_345;
    const sodax = new Sodax({ chains, features, api: { timeout: customTimeout } });
    const backendApiArg = helpers.captured.backendApi[0] as { timeout: number };
    expect(backendApiArg.timeout).toBe(customTimeout);
    // The arg passed to BackendApiService must be `instanceConfig.api`, not `sodaxConfig.api`.
    expect(backendApiArg).toBe(sodax.instanceConfig.api);

    const configArg = helpers.captured.config[0] as { config: SodaxConfig };
    expect(configArg.config).toBe(sodax.instanceConfig);
    const storedApi = configArg.config.api;
    invariant(
      !('baseApiConfig' in storedApi) && !('swapsApiConfig' in storedApi) && !('sponsoringApiConfig' in storedApi),
      'default api config is the flat variant',
    );
    expect(storedApi.timeout).toBe(customTimeout);
  });

  it('forwards the global fee option to ConfigService as a separate held option', () => {
    const fee = { address: '0x4444444444444444444444444444444444444444' as const, percentage: 75 };
    new Sodax({ chains, features, fee });
    // `fee` is a client-side option (like `logger`): handed to ConfigService as its own constructor
    // arg, never read off the merged data config.
    const configArg = helpers.captured.config[0] as { config: SodaxConfig; fee?: unknown };
    expect(configArg.fee).toEqual(fee);
  });

  it('the unmerged override (apiKey stripped, not the merged result) is forwarded to ConfigService as userConfig', () => {
    // `initialize()` re-layers this copy on the dynamic config, so the credential is stripped from it too.
    const override = { api: { timeout: 5 }, apiKey: 'secret-key' };
    new Sodax({ chains, features, ...override });
    const configArg = helpers.captured.config[0] as { config: SodaxConfig; userConfig: unknown };
    expect(configArg.userConfig).toEqual({ api: { timeout: 5 } });
    // And it is distinct from the merged config the service also receives.
    expect(configArg.userConfig).not.toBe(configArg.config);
  });
});

describe('Sodax.initialize', () => {
  it('delegates to config.initialize once per call with no args and returns its ok:true result unchanged', async () => {
    const expected: Result<void> = { ok: true, value: undefined };
    helpers.captured.configInitialize.mockResolvedValue(expected);
    const sodax = new Sodax({ chains, features });

    // Identity (`toBe`) — the facade returns the awaited promise's value as-is, no re-wrapping.
    expect(await sodax.initialize()).toBe(expected);
    expect(helpers.captured.configInitialize).toHaveBeenCalledTimes(1);

    await sodax.initialize();
    expect(helpers.captured.configInitialize).toHaveBeenCalledTimes(2);
    // Both invocations must pass zero arguments — the facade does not synthesize any.
    for (const call of helpers.captured.configInitialize.mock.calls) {
      expect(call).toEqual([]);
    }
  });
});
