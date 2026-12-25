import {
  BITCOIN_CHAIN_KEYS,
  CARDANO_CHAIN_KEYS,
  ChainKeys,
  EVM_SPOKE_ONLY_CHAIN_KEYS,
  INJECTIVE_CHAIN_KEYS,
  NEAR_CHAIN_KEYS,
  SOLANA_CHAIN_KEYS,
  STACKS_CHAIN_KEYS,
  STELLAR_CHAIN_KEYS,
  SUI_CHAIN_KEYS,
  TON_CHAIN_KEYS,
  TRON_CHAIN_KEYS,
  XRP_CHAIN_KEYS,
  ZCASH_CHAIN_KEYS,
  type HubChainKey,
  type SpokeChainKey,
} from '@sodax/types';
import { contractsFor, type ChainContracts } from '../shared/chain/ChainContract.js';
import type { ConfigService } from '../shared/config/ConfigService.js';
import { BitcoinSpokeService } from './bitcoin/BitcoinSpokeService.js';
import { bitcoinContract } from './bitcoin/contract.js';
import { CardanoSpokeService } from './cardano/CardanoSpokeService.js';
import { cardanoContract } from './cardano/contract.js';
import { evmContract, monadContract } from './evm/contract.js';
import { EvmSpokeService } from './evm/EvmSpokeService.js';
import { HederaSpokeService } from './evm/HederaSpokeService.js';
import { MonadSpokeService } from './evm/MonadSpokeService.js';
import { injectiveContract } from './injective/contract.js';
import { InjectiveSpokeService } from './injective/InjectiveSpokeService.js';
import { nearContract } from './near/contract.js';
import { NearSpokeService } from './near/NearSpokeService.js';
import { solanaContract } from './solana/contract.js';
import { SolanaSpokeService } from './solana/SolanaSpokeService.js';
import { stacksContract } from './stacks/contract.js';
import { StacksSpokeService } from './stacks/StacksSpokeService.js';
import { stellarContract } from './stellar/contract.js';
import { StellarSpokeService } from './stellar/StellarSpokeService.js';
import { suiContract } from './sui/contract.js';
import { SuiSpokeService } from './sui/SuiSpokeService.js';
import { tonContract } from './ton/contract.js';
import { TonSpokeService } from './ton/TonSpokeService.js';
import { tronContract } from './tron/contract.js';
import { TronSpokeService } from './tron/TronSpokeService.js';
import { xrpContract } from './xrp/contract.js';
import { XrpSpokeService } from './xrp/XrpSpokeService.js';
import { zcashContract } from './zcash/contract.js';
import { ZcashSpokeService } from './zcash/ZcashSpokeService.js';

/**
 * Every chain family's service, and the contract that serves each chain key except the hub's. This is the one place
 * that names every family: a chain key without a contract here does not compile.
 */
export function connectChains(config: ConfigService) {
  const evm = new EvmSpokeService(config);
  const services = {
    evm,
    injective: new InjectiveSpokeService(config),
    sui: new SuiSpokeService(config),
    solana: new SolanaSpokeService(config),
    stellar: new StellarSpokeService(config),
    bitcoin: new BitcoinSpokeService(config),
    near: new NearSpokeService(config),
    stacks: new StacksSpokeService(config),
    tron: new TronSpokeService(config),
    xrp: new XrpSpokeService(config),
    hedera: new HederaSpokeService(config, evm),
    monad: new MonadSpokeService(config),
    ton: new TonSpokeService(config),
    zcash: new ZcashSpokeService(config),
    cardano: new CardanoSpokeService(config),
  };
  const contracts: ChainContracts<Exclude<SpokeChainKey, HubChainKey>> = {
    ...contractsFor(EVM_SPOKE_ONLY_CHAIN_KEYS, evmContract(services.evm, config)),
    [ChainKeys.MONAD_MAINNET]: monadContract(services.monad),
    ...contractsFor(INJECTIVE_CHAIN_KEYS, injectiveContract(services.injective)),
    ...contractsFor(SUI_CHAIN_KEYS, suiContract(services.sui)),
    ...contractsFor(SOLANA_CHAIN_KEYS, solanaContract(services.solana, config.logger)),
    ...contractsFor(STELLAR_CHAIN_KEYS, stellarContract(services.stellar)),
    ...contractsFor(BITCOIN_CHAIN_KEYS, bitcoinContract(services.bitcoin)),
    ...contractsFor(NEAR_CHAIN_KEYS, nearContract(services.near)),
    ...contractsFor(STACKS_CHAIN_KEYS, stacksContract(services.stacks)),
    ...contractsFor(TRON_CHAIN_KEYS, tronContract(services.tron)),
    ...contractsFor(XRP_CHAIN_KEYS, xrpContract(services.xrp)),
    ...contractsFor(TON_CHAIN_KEYS, tonContract(services.ton)),
    ...contractsFor(ZCASH_CHAIN_KEYS, zcashContract(services.zcash)),
    ...contractsFor(CARDANO_CHAIN_KEYS, cardanoContract(services.cardano)),
  };
  return { services, contracts };
}
