import { ChainKeys, getIntentRelayChainId, spokeChainConfig } from '@sodax/types';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { chains, features } from './all.js';
import { BitcoinSpokeService } from './chains/bitcoin/BitcoinSpokeService.js';
import { CardanoSpokeService } from './chains/cardano/CardanoSpokeService.js';
import { EvmSpokeService } from './chains/evm/EvmSpokeService.js';
import { HederaSpokeService } from './chains/evm/HederaSpokeService.js';
import { MonadSpokeService } from './chains/evm/MonadSpokeService.js';
import { InjectiveSpokeService } from './chains/injective/InjectiveSpokeService.js';
import { NearSpokeService } from './chains/near/NearSpokeService.js';
import { SolanaSpokeService } from './chains/solana/SolanaSpokeService.js';
import { StacksSpokeService } from './chains/stacks/StacksSpokeService.js';
import { StellarSpokeService } from './chains/stellar/StellarSpokeService.js';
import { SuiSpokeService } from './chains/sui/SuiSpokeService.js';
import { TonSpokeService } from './chains/ton/TonSpokeService.js';
import { TronSpokeService } from './chains/tron/TronSpokeService.js';
import { XrpSpokeService } from './chains/xrp/XrpSpokeService.js';
import { ZcashSpokeService } from './chains/zcash/ZcashSpokeService.js';
import { BridgeService } from './features/bridge/BridgeService.js';
import { DexService } from './features/dex/DexService.js';
import { LeverageYieldService } from './features/leverageYield/LeverageYieldService.js';
import { MigrationService } from './features/migration/MigrationService.js';
import { MoneyMarketService } from './features/moneyMarket/MoneyMarketService.js';
import { PartnerService } from './features/partners/PartnerService.js';
import { RecoveryService } from './features/recovery/RecoveryService.js';
import { SponsoringService } from './features/sponsoring/SponsoringService.js';
import { StakingService } from './features/staking/StakingService.js';
import { SwapService } from './features/swaps/SwapService.js';
import { delivery } from './delivery/index.js';
import { chainKeyOf, printable, untyped } from './test-utils/recordChainQuestions.js';
import { expectErr, expectOk } from './test-utils/result.js';
import { serve } from './test-utils/scriptedFetch.js';
import type { ChainServices, ChainTypeName } from './shared/chain/ChainEntry.js';
import { Sodax, isListedChainKey } from './Sodax.js';
import { type Entries, untypedInstance } from './test-utils/instance.js';
import type { FeatureName, FeatureServices } from './shared/entities/FeatureEntry.js';

type ClassOf<Service> = abstract new (...args: never[]) => Service;

/** Every chain service on `sodax.spoke`: its class, and the chain type whose entry brings it. */
const CHAIN_SERVICES: { readonly [S in keyof ChainServices]: [ClassOf<ChainServices[S]>, ChainTypeName] } = {
  evm: [EvmSpokeService, 'evm'],
  hedera: [HederaSpokeService, 'evm'],
  monad: [MonadSpokeService, 'evm'],
  injective: [InjectiveSpokeService, 'injective'],
  sui: [SuiSpokeService, 'sui'],
  solana: [SolanaSpokeService, 'solana'],
  stellar: [StellarSpokeService, 'stellar'],
  bitcoin: [BitcoinSpokeService, 'bitcoin'],
  near: [NearSpokeService, 'near'],
  stacks: [StacksSpokeService, 'stacks'],
  tron: [TronSpokeService, 'tron'],
  xrp: [XrpSpokeService, 'xrp'],
  ton: [TonSpokeService, 'ton'],
  zcash: [ZcashSpokeService, 'zcash'],
  cardano: [CardanoSpokeService, 'cardano'],
};

const FEATURE_SERVICES: { readonly [F in FeatureName]: ClassOf<FeatureServices[F]> } = {
  swaps: SwapService,
  moneyMarket: MoneyMarketService,
  dex: DexService,
  migration: MigrationService,
  bridge: BridgeService,
  staking: StakingService,
  partners: PartnerService,
  recovery: RecoveryService,
  leverageYield: LeverageYieldService,
  sponsoring: SponsoringService,
};

const SETS: Record<string, Entries> = {
  'every entry': { chains, features },
  'the EVM entry and the swaps entry': { chains: { evm: chains.evm }, features: { swaps: features.swaps } },
  'no entry': { chains: {}, features: {} },
};

const SONIC = ChainKeys.SONIC_MAINNET;
/** The selector of `simulateRecvMessage(uint256,bytes,bytes)`. */
const SIMULATE_RECV_MESSAGE = '0xb889587e';
const USER = '0x1111111111111111111111111111111111111111';

describe.each(Object.entries(SETS))('an instance built from %s', (_name, entries) => {
  const instance = untypedInstance(entries);

  it.each(Object.entries(CHAIN_SERVICES))(
    'has sodax.spoke.%s exactly when its chain type was given',
    (name, expected) => {
      const [serviceClass, chainType] = expected;
      const read = () => Reflect.get(instance.spoke, name);
      if (chainType in entries.chains) expect(read()).toBeInstanceOf(serviceClass);
      else
        expect(read).toThrow(
          `sodax.spoke.${name} was read, and the chain type "${chainType}" is not in \`chains\`. Add it: import { ${chainType} } from '@sodax/sdk/chains/${chainType}' and pass it in \`chains\` of new Sodax({ chains, features }).`,
        );
    },
  );

  it.each(Object.entries(FEATURE_SERVICES))('has sodax.%s exactly when its feature was given', (name, serviceClass) => {
    const read = () => Reflect.get(instance, name);
    if (name in entries.features) expect(read()).toBeInstanceOf(serviceClass);
    else
      expect(read).toThrow(
        `sodax.${name} was read, and "${name}" is not in \`features\`. Add it: import { ${name} } from '@sodax/sdk/features/${name}' and pass it in \`features\` of new Sodax({ chains, features }).`,
      );
  });

  it('lists only what it was given, so copying or printing it reads nothing that throws', () => {
    const given = Object.entries(CHAIN_SERVICES).filter(([, [, chainType]]) => chainType in entries.chains);
    expect(Object.keys(instance.spoke)).toEqual(expect.arrayContaining(['sonic', ...given.map(([name]) => name)]));
    expect(Object.keys(instance.spoke).filter(name => name in CHAIN_SERVICES)).toHaveLength(given.length);
    expect(
      Object.keys(instance)
        .filter(name => name in FEATURE_SERVICES)
        .sort(),
    ).toEqual(Object.keys(entries.features).sort());
    expect(() => ({ ...instance, spoke: { ...instance.spoke } })).not.toThrow();
  });

  it('reads a balance on the hub', async () => {
    const getBalance = vi.spyOn(instance.spoke.sonic.publicClient, 'getBalance').mockResolvedValueOnce(1_234n);
    const balance = await instance.spoke.getWalletBalance({
      srcChainKey: SONIC,
      srcAddress: USER,
      token: spokeChainConfig[SONIC].supportedTokens.S,
    });
    expect(expectOk(balance)).toBe(1_234n);
    expect(getBalance).toHaveBeenCalledWith({ address: USER });
  });

  it("serves the hub's chain key, and a spoke chain key exactly when its chain type was given", () => {
    expect(instance.spoke.ask(SONIC).approval).not.toBeNull();
    for (const [chainKey, chainType] of [
      [ChainKeys.BASE_MAINNET, 'evm'],
      [ChainKeys.STELLAR_MAINNET, 'stellar'],
    ] as const) {
      const ask = () => instance.spoke.ask(chainKey);
      if (chainType in entries.chains) expect(ask().approval).not.toBeNull();
      else
        expect(ask).toThrow(
          `The chain type "${chainType}" is not in \`chains\`, and a call that acts on ${chainKey} needs it. Add it: import { ${chainType} } from '@sodax/sdk/chains/${chainType}' and pass it in \`chains\` of new Sodax({ chains, features }).`,
        );
    }
  });

  it('answers nothing for a key that is no chain, as it always did', () => {
    expect(instance.spoke.ask(chainKeyOf('not-a-chain')).approval).toBeNull();
  });

  it('lists the entries the record itself holds: one it only inherits is not listed, whatever its type says', () => {
    class Inherited {
      get evm() {
        return chains.evm;
      }
    }
    const inherited = new Sodax({ chains: new Inherited(), features: {} });
    expect(isListedChainKey(inherited, ChainKeys.BASE_MAINNET)).toBe(false);
    expect(() => inherited.spoke.getSpokeService(ChainKeys.BASE_MAINNET)).toThrow(/chains\/evm/);
  });

  it.each(['constructor', 'toString', '__proto__', 'hasOwnProperty'])(
    'does not list %s, a name every object has',
    name => {
      expect(instance.spoke.isListed(chainKeyOf(name))).toBe(false);
      expect(isListedChainKey(instance, chainKeyOf(name))).toBe(false);
      expect(instance.spoke.ask(chainKeyOf(name)).approval).toBeNull();
    },
  );
});

describe('the instance built from the EVM entry and the swaps entry', () => {
  const instance = new Sodax({ chains: { evm: chains.evm }, features: { swaps: features.swaps } });
  const stellar = spokeChainConfig[ChainKeys.STELLAR_MAINNET];
  const usdc = stellar.supportedTokens.USDC.address;
  const usdcLine = stellar.trustlineConfigs.find(line => line.contractId === usdc);
  const RECIPIENT = 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN';
  const HUB_WALLET = `0x${'44'.repeat(20)}`;

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('creates a swap from an EVM chain that pays out on Stellar, a chain type it was not given', async () => {
    const sent = serve(({ url, body }) => {
      // The recipient's account, with a trustline that has room.
      if (url.startsWith(stellar.horizonRpcUrl)) {
        const line = { limit: '1000.0000000', balance: '0.0000000', is_authorized: true };
        const asset = { asset_code: usdcLine?.assetCode, asset_issuer: usdcLine?.assetIssuer };
        return { status: 200, json: { balances: [{ ...line, ...asset }] } };
      }
      // The hub simulates the deposit, and says it would arrive by reverting with these words.
      if (printable(body).includes(SIMULATE_RECV_MESSAGE)) {
        return { status: 200, json: { jsonrpc: '2.0', id: 1, error: { code: 3, message: 'Simulation completed' } } };
      }
      return { status: 200, json: { jsonrpc: '2.0', id: 1, result: `0x${'00'.repeat(12)}${HUB_WALLET.slice(2)}` } };
    });

    const created = await instance.swaps.createIntent({
      params: {
        inputToken: spokeChainConfig[ChainKeys.BSC_MAINNET].supportedTokens.USDC.address,
        outputToken: usdc,
        inputAmount: 1_000_000_000_000_000_000n,
        minOutputAmount: 900_000n,
        deadline: 0n,
        allowPartialFill: false,
        srcChainKey: ChainKeys.BSC_MAINNET,
        dstChainKey: ChainKeys.STELLAR_MAINNET,
        srcAddress: USER,
        dstAddress: RECIPIENT,
        solver: '0x0000000000000000000000000000000000000000',
        data: '0x',
      },
      raw: true,
    });

    const { tx, intent } = expectOk(created);
    expect(tx).toMatchObject({ to: spokeChainConfig[ChainKeys.BSC_MAINNET].addresses.assetManager });
    expect(intent.dstChain).toBe(getIntentRelayChainId(ChainKeys.STELLAR_MAINNET));
    expect(intent.dstAddress).toBe(delivery.STELLAR.address.encodeRecipient(RECIPIENT, ChainKeys.STELLAR_MAINNET));
    expect(sent.filter(({ url }) => url.startsWith(stellar.horizonRpcUrl)).map(({ url }) => url)).toEqual([
      `${stellar.horizonRpcUrl}/accounts/${RECIPIENT}`,
    ]);
    expect(() => Reflect.get(instance.spoke, 'stellar')).toThrow();
  });

  it('refuses a swap from a chain type it was not given, before any network request', async () => {
    const sent = serve(() => ({ fails: 'a network request was made' }));
    const refused = await instance.swaps.createIntent(untyped({ params: { srcChainKey: ChainKeys.STELLAR_MAINNET } }));
    expectErr(refused, 'VALIDATION_FAILED', { field: 'srcChainKey', reason: 'chain-not-listed' });
    expect(sent).toEqual([]);
  });
});

describe('a feature that cannot work without a chain type', () => {
  it('refuses to be built without it, naming the entry to give', () => {
    expect(() => untypedInstance({ chains: {}, features: { sponsoring: features.sponsoring } })).toThrow(
      "features.sponsoring needs chains.stellar: import { stellar } from '@sodax/sdk/chains/stellar' and pass it in `chains` of new Sodax({ chains, features }).",
    );
  });

  it('is built with it', () => {
    const instance = new Sodax({
      chains: { stellar: chains.stellar },
      features: { sponsoring: features.sponsoring },
    });
    expect(instance.sponsoring).toBeInstanceOf(SponsoringService);
  });
});
