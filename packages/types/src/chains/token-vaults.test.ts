import { describe, expect, it } from 'vitest';
import { ChainKeys } from './chains.js';
import {
  SodaTokens,
  bscSupportedTokens,
  cardanoSupportedTokens,
  nearSupportedTokens,
  solanaSupportedTokens,
  supportedTokensByChain,
  zcashSupportedTokens,
  type XToken,
} from './tokens.js';
import { swapSupportedTokens, stagingSwapSupportedTokens } from '../swap/swap.js';
import { moneyMarketSupportedTokens, moneyMarketReserveAssets } from '../moneyMarket/moneyMarket.js';

const hubVaults = Object.values(SodaTokens);
const hubVaultAddresses = new Set<XToken['vault']>(hubVaults.map(token => token.address));
const stagingTokens: readonly XToken[] = Object.values(stagingSwapSupportedTokens).flat();

describe('canonical hub vaults', () => {
  it.each(hubVaults)('$symbol is its own Sonic hub asset and vault', token => {
    expect(token.chainKey).toBe(ChainKeys.SONIC_MAINNET);
    expect(token.hubAsset).toBe(token.address);
    expect(token.vault).toBe(token.address);
  });
});

describe('staging swap token references', () => {
  it.each(stagingTokens)('$symbol on $chainKey uses canonical registry metadata', token => {
    expect(Object.values(supportedTokensByChain[token.chainKey])).toContain(token);
    expect(token.vault === token.hubAsset || hubVaultAddresses.has(token.vault)).toBe(true);
  });
});

describe('ADA and ZEC vault feature membership', () => {
  it('enables the ADA vault and Cardano and BSC ADA for production swaps', () => {
    const token = SodaTokens.sodaADA;
    expect(swapSupportedTokens[token.chainKey]).toContainEqual(token);
    expect(stagingSwapSupportedTokens[token.chainKey]).not.toContainEqual(token);
    expect(swapSupportedTokens[ChainKeys.CARDANO_MAINNET]).toContainEqual(cardanoSupportedTokens.ADA);
    expect(swapSupportedTokens[ChainKeys.BSC_MAINNET]).toContainEqual(bscSupportedTokens.ADA);
  });

  it('keeps Solana ZEC out of the ZEC vault without enabling hub swaps of the vault', () => {
    const token = SodaTokens.sodaZEC;
    expect(token).toMatchObject({
      address: '0xf54339b1df8d9cebf69665fdf002310a4f2fe9ee',
      hubAsset: '0xf54339b1df8d9cebf69665fdf002310a4f2fe9ee',
      vault: '0xf54339b1df8d9cebf69665fdf002310a4f2fe9ee',
    });
    expect(solanaSupportedTokens.ZEC.vault).toBe(solanaSupportedTokens.ZEC.hubAsset);
    expect(stagingSwapSupportedTokens[token.chainKey]).not.toContainEqual(token);
    expect(swapSupportedTokens[token.chainKey]).not.toContainEqual(token);
  });

  it('lists the ADA vault as a money-market reserve, backing Cardano ADA', () => {
    const token = SodaTokens.sodaADA;
    expect(moneyMarketSupportedTokens[token.chainKey]).toContainEqual(token);
    expect(moneyMarketReserveAssets).toContain(token.address);
    expect(moneyMarketSupportedTokens[ChainKeys.CARDANO_MAINNET]).toEqual([cardanoSupportedTokens.ADA]);
    expect(cardanoSupportedTokens.ADA.vault).toBe(token.address);
    expect(bscSupportedTokens.ADA.vault).toBe(token.address);
    expect(moneyMarketSupportedTokens[ChainKeys.BSC_MAINNET]).toContainEqual(bscSupportedTokens.ADA);
  });

  it('lists the ZEC vault as a money-market reserve, backing Zcash and NEAR ZEC', () => {
    const token = SodaTokens.sodaZEC;
    expect(supportedTokensByChain[ChainKeys.SONIC_MAINNET].sodaZEC).toBe(token);
    expect(moneyMarketSupportedTokens[token.chainKey]).toContainEqual(token);
    expect(moneyMarketReserveAssets).toContain(token.address);
    expect(zcashSupportedTokens.ZEC.vault).toBe(token.address);
    expect(moneyMarketSupportedTokens[ChainKeys.ZCASH_MAINNET]).toContainEqual(zcashSupportedTokens.ZEC);
    expect(nearSupportedTokens.ZEC.vault).toBe(token.address);
    expect(moneyMarketSupportedTokens[ChainKeys.NEAR_MAINNET]).toContainEqual(nearSupportedTokens.ZEC);
  });
});
