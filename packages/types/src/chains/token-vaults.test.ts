import { describe, expect, it } from 'vitest';
import { ChainKeys } from './chains.js';
import {
  SodaTokens,
  cardanoSupportedTokens,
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
  it('enables the ADA vault only for staging swaps', () => {
    const token = SodaTokens.sodaADA;
    expect(stagingSwapSupportedTokens[token.chainKey]).toContain(token);
    expect(swapSupportedTokens[token.chainKey]).not.toContainEqual(token);
  });

  it('uses the ZEC vault to back Solana ZEC without enabling hub swaps', () => {
    const token = SodaTokens.sodaZEC;
    expect(token).toMatchObject({
      address: '0xf4af0aa80f079d5bff230c5b12109fa19b24f558',
      hubAsset: '0xf4af0aa80f079d5bff230c5b12109fa19b24f558',
      vault: '0xf4af0aa80f079d5bff230c5b12109fa19b24f558',
    });
    expect(solanaSupportedTokens.ZEC.vault).toBe(token.address);
    expect(stagingSwapSupportedTokens[token.chainKey]).not.toContainEqual(token);
    expect(swapSupportedTokens[token.chainKey]).not.toContainEqual(token);
  });

  it('lists the ADA vault as a money-market reserve, backing Cardano ADA', () => {
    const token = SodaTokens.sodaADA;
    expect(moneyMarketSupportedTokens[token.chainKey]).toContainEqual(token);
    expect(moneyMarketReserveAssets).toContain(token.address);
    expect(moneyMarketSupportedTokens[ChainKeys.CARDANO_MAINNET]).toEqual([cardanoSupportedTokens.ADA]);
    expect(cardanoSupportedTokens.ADA.vault).toBe(token.address);
  });

  it('lists the ZEC vault as a money-market reserve, backing Zcash ZEC', () => {
    const token = SodaTokens.sodaZECv2;
    expect(moneyMarketReserveAssets).not.toContain(SodaTokens.sodaZEC.address);
    expect(supportedTokensByChain[ChainKeys.SONIC_MAINNET].sodaZECv2).toBe(token);
    expect(moneyMarketSupportedTokens[token.chainKey]).toContainEqual(token);
    expect(moneyMarketReserveAssets).toContain(token.address);
    expect(zcashSupportedTokens.ZEC.vault).toBe(token.address);
    expect(moneyMarketSupportedTokens[ChainKeys.ZCASH_MAINNET]).toContainEqual(zcashSupportedTokens.ZEC);
  });
});
