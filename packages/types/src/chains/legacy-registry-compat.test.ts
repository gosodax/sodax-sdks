import { describe, expect, it } from 'vitest';
import { ChainKeys, hubConfig, spokeChainConfig } from './chains.js';
import {
  HubVaultSymbols,
  LsodaTokens,
  SodaTokens,
  hederaSupportedTokens,
  robinhoodSupportedTokens,
  stellarSupportedTokens,
  type XToken,
} from './tokens.js';
import { swapSupportedTokens } from '../swap/swap.js';
import { moneyMarketReserveAssets, moneyMarketSupportedTokens } from '../moneyMarket/moneyMarket.js';

// Registry order and membership as of origin/main @ fd4f450d. Every legacy sequence must survive as an unchanged
// prefix, so a reorder or a dropped entry fails here instead of in a consumer.
const EQUITY_SYMBOLS = [
  'SPCX',
  'NVDA',
  'GME',
  'MSTR',
  'AAPL',
  'TSLA',
  'MU',
  'SNDK',
  'SPY',
  'QQQ',
  'SGOV',
  'USO',
  'SLV',
  'GOOGL',
  'AMZN',
  'MSFT',
  'META',
  'CRCL',
  'COIN',
  'PLTR',
  'TSM',
  'AMD',
  'INTC',
  'BABA',
  'AMC',
  'HIMS',
  'LLY',
  'COST',
  'TTWO',
  'RBLX',
  'IBM',
  'MRNA',
  'LULU',
  'SNAP',
  'WYFI',
  'RIVN',
  'NFLX',
  'BULL',
  'QUBT',
  'NET',
  'SKHY',
  'JNJ',
  'UPS',
  'DJT',
  'RDDT',
  'GLD',
] as const;

const LEGACY_HUB_VAULT_SYMBOLS: readonly string[] = [
  'sodaAVAX',
  'sodaBNB',
  'sodaETH',
  'sodaBTC',
  'sodaWBTC',
  'sodaSUI',
  'sodaINJ',
  'sodaXLM',
  'sodaSOL',
  'sodaSODA',
  'sodaUSDT',
  'sodaUSDC',
  'bnUSD',
  'sodaPOL',
  'sodaS',
  'IbnUSD',
  'sodaHYPE',
  'sodaRBNT',
  'sodaLL',
  'sodaWEETH',
  'sodaWSTETH',
  'sodaNEAR',
  'sodaKAIA',
  'sodaSTX',
  'sodaSUSDS',
  'sodaHBAR',
  'sodaJITOSOL',
  'sodaUSDS',
  'sodaUSSD',
];

const LEGACY_SODA_TOKEN_KEYS: readonly string[] = [
  'sodaBNB',
  'sodaAVAX',
  'sodaETH',
  'sodaBTC',
  'sodaWBTC',
  'sodaSOL',
  'sodaXLM',
  'sodaINJ',
  'sodaSUI',
  'bnUSD',
  'sodaUSDC',
  'sodaUSDT',
  'IbnUSD',
  'sodaS',
  'sodaPOL',
  'sodaSODA',
  'sodaHYPE',
  'sodaRBNT',
  'sodaLL',
  'sodaWEETH',
  'sodaWSTETH',
  'sodaNEAR',
  'sodaKAIA',
  'sodaSTX',
  'sodaSUSDS',
  'sodaHBAR',
  'sodaJITOSOL',
  'sodaUSDS',
  'sodaUSSD',
];

const LEGACY_STELLAR_TOKEN_KEYS: readonly string[] = [
  'bnUSD',
  'XLM',
  'USDC',
  'legacybnUSD',
  'SODA',
  'sodaETH',
  'sodaBTC',
  'sodaBNB',
  'ETH',
  'BTC',
  'BNB',
  'SOL',
  'SUI',
  'AVAX',
  'INJ',
  'POL',
  'HYPE',
  'NEAR',
  'HBAR',
  'USDS',
];

const LEGACY_HEDERA_TOKEN_KEYS: readonly string[] = [
  'HBAR',
  'bnUSD',
  'SODA',
  'USDC',
  'ETH',
  'BTC',
  'BNB',
  'SOL',
  'SUI',
  'AVAX',
  'INJ',
  'POL',
  'HYPE',
  'NEAR',
  'USDS',
  'XLM',
];

const LEGACY_ROBINHOOD_TOKEN_KEYS: readonly string[] = ['ETH', 'bnUSD', 'SODA', 'USDG'];

const LEGACY_STELLAR_TRUSTLINE_CODES: readonly string[] = [
  'USDC',
  'bnUSD',
  'SODA',
  'sodaETH',
  'sodaBTC',
  'sodaBNB',
  'ETH',
  'BTC',
  'BNB',
  'SOL',
  'SUI',
  'AVAX',
  'INJ',
  'POL',
  'HYPE',
  'NEAR',
  'HBAR',
  'USDS',
];

const LEGACY_SWAP_SONIC_PREFIX: readonly string[] = [
  'S:0x0000000000000000000000000000000000000000',
  'WETH:0x50c42dEAcD8Fc9773493ED674b675bE577f2634b',
  'USDC:0x29219dd400f2Bf60E5a23d13Be72B486D4038894',
  'USDT:0x6047828dc181963ba44974801FF68e538dA5eaF9',
  'wS:0x039e2fB66102314Ce7b64Ce5Ce3E5183bc94aD38',
  'SODA:0x7c7d53EEcda37a87ce0D5bf8E0b24512A48dC963',
  'USSD:0x000000000eCcFf26B795F73fb0A70d48da657fEf',
  'BNB:0x40Cd41b35DB9e5109ae7E54b44De8625dB320E6b',
  'AVAX:0x14238D267557E9d799016ad635B53CD15935d290',
  'sodaETH:0x4effB5813271699683C25c734F4daBc45B363709',
  'BTC:0x7A1A5555842Ad2D0eD274d09b5c4406a95799D5d',
  'sodaWBTC:0x811C3fCc13f9c2a23AE2Ae2DCadacFAC6eb5f0eB',
  'SOL:0xdEa692287E2cE8Cb08FA52917Be0F16b1DACDC87',
  'XLM:0x6BC8C37cba91F76E68C9e6d689A9C21E4d32079B',
  'INJ:0x1f22279C89B213944b7Ea41daCB0a868DdCDFd13',
  'SUI:0xdc5B4b00F98347E95b9F94911213DAB4C687e1e3',
  'bnUSD:0xE801CA34E19aBCbFeA12025378D19c4FBE250131',
  'sodaUSDC:0xAbbb91c0617090F0028BDC27597Cd0D038F3A833',
  'sodaUSDT:0xbDf1F453FCB61424011BBDDCB96cFDB30f3Fe876',
  'IbnUSD:0x9D4b663Eb075d2a1C7B8eaEFB9eCCC0510388B51',
  'sodaS:0x62ecc3Eeb80a162c57624B3fF80313FE69f5203e',
  'POL:0x208ED38f4783328aA9eBFeC360D32e7520A9B779',
  'sodaSODA:0x21685E341DE7844135329914Be6Bd8D16982d834',
  'HYPE:0x6E81124fC5d2Bf666B16a0A5d90066eBf35c7411',
  'RBNT:0x4B207114F9118dEAC56436e1aE3c45648783c7Ac',
  'LL:0x14C5eB2D25dFb834852dFc85744875d1eCb09748',
  'weETH:0xCb6B152D3a943f25157381aFcA7fEFCD2ef5a357',
  'wstETH:0x58b0538D7EEaeE69EF32f9F1dE5cbF32A10a977B',
  'NEAR:0xf4ba497c9b805e4bd88a8a9e6a7b8f74984c3e39',
  'KAIA:0xD7d41b5f803b6A40F8A6eAa34E459A4564e39891',
  'STX:0x1Fbe5229e9d189F26bEE77E5bFa24309FdA90483',
  'sUSDS:0x243b0c26c8b38793908d7C64e8510f21B19B4613',
  'HBAR:0x3BB956cc8922E1Ba4148dc10eD1b4Fa19aa599c4',
  'JitoSOL:0xe1bad4400d947Bc4fa66f9c0A143D800002083a0',
  'sodaUSSD:0xb780e09576C2667ba9F5B80FbAb2e6b8A0a21e37',
];

const LEGACY_SWAP_STELLAR: readonly string[] = [
  'XLM:CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA',
  'bnUSD:CD6YBFFWMU2UJHX2NGRJ7RN76IJVTCC7MRA46DUBXNB7E6W7H7JRJ2CX',
  'USDC:CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75',
  'SODA:CAH5LKJC2ZB4RVUVEVL2QWJWNJLHQE2UF767ILLQ5EQ4O3OURR2XIUGM',
  'sodaETH:CDK5EWVTZLGSLI6D5OSES7XUKWZUKBXDRNOWUVDNPP5RJRP5EYWCW7SL',
  'sodaBTC:CD6XWBW74YVFDQQYUM2GALCULMA5MAWGP6NTCWF3ZYXP4Z7MEVY4JKBX',
  'sodaBNB:CCXTXZAFLVNTMORVWYB6BGL7YEW3U3ONDAL2FGBRGDUQH7AGANVQPRS6',
  'ETH:CCC6TZWLAHZT2NRVEEOZRPVLUKWVJVKZ3TM347DCCO2QBWNAA5MHROSJ',
  'BTC:CBSKI7SY2AP6IIN7IBROZP2CJES67ARMHQYZWT7A7PKH67KGDK2DIRMA',
  'BNB:CC6C3QCSK3WYM2ZENQ5MHA3QPNAKYOZFAGWH5PPU3MVDE3C2YNS7CHMF',
  'SOL:CB5YRZTKA37DND672WZZXI3BQ66P4PQEJ6VQA3TDG2YLUAGADBP2VCUR',
  'SUI:CBAIKWGVYLCCXGW3CSIXE7JCNNVLBAA6UWMOHMEI5FO4UEXB3BZBMT2W',
  'AVAX:CC246EHXEDAC7ASKQ7SIFAJCBVDTV35EH4I75KM4ZELVRH5YJFRABWIW',
  'INJ:CATSVDWZE26QQLX552CMFJHO2MXDEXM7NSW32WP5FU2FFURNAFEUQSAO',
  'POL:CBEFOLE2WVJDQ2O2S3HHV6VTUE5RU4DTLSMMRBSB4AWGJPXBWFKK2PKW',
  'HYPE:CDOQFNKW6B3PBPTLNRQSQVAYUA7HFWGGR7TB5BC5PMZ4HU2M2XGPMGTE',
  'NEAR:CCOJZW4X77T4DNJLV7F6DWKTHDWUS7MRFBZP6BZXT3ZYQFMYDVFVS4EK',
  'HBAR:CCFYC6XGCC6ONVVM7FIAD3Q5KAJUXUDEXLQCQUKP6LN2AKVOGKUQ3JOY',
  'USDS:CC552JLYIJROE24VZFSMO7GBKQOOIQ6R52E3VQSQYC7NMFYAVMC7GQHS',
];

const LEGACY_SWAP_HEDERA: readonly string[] = [
  'HBAR:0x0000000000000000000000000000000000000000',
  'bnUSD:0x0000000000000000000000000000000000a0286a',
  'USDC:0x000000000000000000000000000000000006f89a',
  'SODA:0x0000000000000000000000000000000000a02869',
  'ETH:0x0000000000000000000000000000000000a4e7fa',
  'BTC:0x0000000000000000000000000000000000a4e800',
  'BNB:0x0000000000000000000000000000000000a4e801',
  'SOL:0x0000000000000000000000000000000000a4e802',
  'SUI:0x0000000000000000000000000000000000a4e803',
  'AVAX:0x0000000000000000000000000000000000a4e804',
  'INJ:0x0000000000000000000000000000000000a4e805',
  'POL:0x0000000000000000000000000000000000a4e806',
  'HYPE:0x0000000000000000000000000000000000a4e808',
  'NEAR:0x0000000000000000000000000000000000a4e809',
  'USDS:0x0000000000000000000000000000000000a4e80a',
  'XLM:0x0000000000000000000000000000000000a4e810',
];

const LEGACY_SWAP_ROBINHOOD: readonly string[] = [
  'ETH:0x0000000000000000000000000000000000000000',
  'bnUSD:0x3cd95C469be0EDFD12Bd4F3a4436B132B7908DF4',
  'SODA:0xA256dd181C3f6E5eC68C6869f5D50a712d47212e',
  'USDG:0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168',
];

// HBAR left the money market (#574): the lending pool has no HBAR reserve.
const LEGACY_MONEY_MARKET_SONIC: readonly string[] = [
  'S:0x0000000000000000000000000000000000000000',
  'WETH:0x50c42dEAcD8Fc9773493ED674b675bE577f2634b',
  'USDC:0x29219dd400f2Bf60E5a23d13Be72B486D4038894',
  'USDT:0x6047828dc181963ba44974801FF68e538dA5eaF9',
  'wS:0x039e2fB66102314Ce7b64Ce5Ce3E5183bc94aD38',
  'SODA:0x7c7d53EEcda37a87ce0D5bf8E0b24512A48dC963',
  'USSD:0x000000000eCcFf26B795F73fb0A70d48da657fEf',
  'BNB:0x40Cd41b35DB9e5109ae7E54b44De8625dB320E6b',
  'AVAX:0x14238D267557E9d799016ad635B53CD15935d290',
  'sodaETH:0x4effB5813271699683C25c734F4daBc45B363709',
  'BTC:0x7A1A5555842Ad2D0eD274d09b5c4406a95799D5d',
  'sodaWBTC:0x811C3fCc13f9c2a23AE2Ae2DCadacFAC6eb5f0eB',
  'SOL:0xdEa692287E2cE8Cb08FA52917Be0F16b1DACDC87',
  'XLM:0x6BC8C37cba91F76E68C9e6d689A9C21E4d32079B',
  'INJ:0x1f22279C89B213944b7Ea41daCB0a868DdCDFd13',
  'SUI:0xdc5B4b00F98347E95b9F94911213DAB4C687e1e3',
  'bnUSD:0xE801CA34E19aBCbFeA12025378D19c4FBE250131',
  'sodaUSDC:0xAbbb91c0617090F0028BDC27597Cd0D038F3A833',
  'sodaUSDT:0xbDf1F453FCB61424011BBDDCB96cFDB30f3Fe876',
  'IbnUSD:0x9D4b663Eb075d2a1C7B8eaEFB9eCCC0510388B51',
  'sodaS:0x62ecc3Eeb80a162c57624B3fF80313FE69f5203e',
  'POL:0x208ED38f4783328aA9eBFeC360D32e7520A9B779',
  'sodaSODA:0x21685E341DE7844135329914Be6Bd8D16982d834',
  'HYPE:0x6E81124fC5d2Bf666B16a0A5d90066eBf35c7411',
  'RBNT:0x4B207114F9118dEAC56436e1aE3c45648783c7Ac',
  'LL:0x14C5eB2D25dFb834852dFc85744875d1eCb09748',
  'weETH:0xCb6B152D3a943f25157381aFcA7fEFCD2ef5a357',
  'wstETH:0x58b0538D7EEaeE69EF32f9F1dE5cbF32A10a977B',
  'NEAR:0xf4ba497c9b805e4bd88a8a9e6a7b8f74984c3e39',
  'KAIA:0xD7d41b5f803b6A40F8A6eAa34E459A4564e39891',
  'STX:0x1Fbe5229e9d189F26bEE77E5bFa24309FdA90483',
  'sUSDS:0x243b0c26c8b38793908d7C64e8510f21B19B4613',
  'JitoSOL:0xe1bad4400d947Bc4fa66f9c0A143D800002083a0',
  'USDS:0xA3AeFa2BAfEAB479c4Aca6024A16906bbC75566e',
  'sodaUSSD:0xb780e09576C2667ba9F5B80FbAb2e6b8A0a21e37',
];

const LEGACY_MONEY_MARKET_RESERVE_ASSETS: readonly string[] = [
  '0x40Cd41b35DB9e5109ae7E54b44De8625dB320E6b',
  '0x14238D267557E9d799016ad635B53CD15935d290',
  '0x4effB5813271699683C25c734F4daBc45B363709',
  '0x7A1A5555842Ad2D0eD274d09b5c4406a95799D5d',
  '0x811C3fCc13f9c2a23AE2Ae2DCadacFAC6eb5f0eB',
  '0xdEa692287E2cE8Cb08FA52917Be0F16b1DACDC87',
  '0x6BC8C37cba91F76E68C9e6d689A9C21E4d32079B',
  '0x1f22279C89B213944b7Ea41daCB0a868DdCDFd13',
  '0xdc5B4b00F98347E95b9F94911213DAB4C687e1e3',
  '0xE801CA34E19aBCbFeA12025378D19c4FBE250131',
  '0xAbbb91c0617090F0028BDC27597Cd0D038F3A833',
  '0xbDf1F453FCB61424011BBDDCB96cFDB30f3Fe876',
  '0x9D4b663Eb075d2a1C7B8eaEFB9eCCC0510388B51',
  '0x62ecc3Eeb80a162c57624B3fF80313FE69f5203e',
  '0x208ED38f4783328aA9eBFeC360D32e7520A9B779',
  '0x21685E341DE7844135329914Be6Bd8D16982d834',
  '0x6E81124fC5d2Bf666B16a0A5d90066eBf35c7411',
  '0x4B207114F9118dEAC56436e1aE3c45648783c7Ac',
  '0x14C5eB2D25dFb834852dFc85744875d1eCb09748',
  '0xCb6B152D3a943f25157381aFcA7fEFCD2ef5a357',
  '0x58b0538D7EEaeE69EF32f9F1dE5cbF32A10a977B',
  '0xf4ba497c9b805e4bd88a8a9e6a7b8f74984c3e39',
  '0xD7d41b5f803b6A40F8A6eAa34E459A4564e39891',
  '0x1Fbe5229e9d189F26bEE77E5bFa24309FdA90483',
  '0x243b0c26c8b38793908d7C64e8510f21B19B4613',
  '0xe1bad4400d947Bc4fa66f9c0A143D800002083a0',
  '0xA3AeFa2BAfEAB479c4Aca6024A16906bbC75566e',
  '0xb780e09576C2667ba9F5B80FbAb2e6b8A0a21e37',
  '0xE801CA34E19aBCbFeA12025378D19c4FBE250131',
];

// Reserves added after the legacy snapshot was frozen, in the order they are appended.
const APPENDED_MONEY_MARKET_RESERVE_ASSETS: readonly string[] = [
  // XRP vault, listed as a reserve by the XRP spoke.
  '0xb89B3a6633fb06CAB86b7d54e2f6913C51a73952',
];

const LEGACY_MONEY_MARKET_ROBINHOOD: readonly string[] = [
  'ETH:0x0000000000000000000000000000000000000000',
  'bnUSD:0x3cd95C469be0EDFD12Bd4F3a4436B132B7908DF4',
  'SODA:0xA256dd181C3f6E5eC68C6869f5D50a712d47212e',
  'USDG:0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168',
];

const LEGACY_MONEY_MARKET_STELLAR: readonly string[] = [
  'XLM:CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA',
  'bnUSD:CD6YBFFWMU2UJHX2NGRJ7RN76IJVTCC7MRA46DUBXNB7E6W7H7JRJ2CX',
  'SODA:CAH5LKJC2ZB4RVUVEVL2QWJWNJLHQE2UF767ILLQ5EQ4O3OURR2XIUGM',
  'USDC:CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75',
  'sodaETH:CDK5EWVTZLGSLI6D5OSES7XUKWZUKBXDRNOWUVDNPP5RJRP5EYWCW7SL',
  'sodaBTC:CD6XWBW74YVFDQQYUM2GALCULMA5MAWGP6NTCWF3ZYXP4Z7MEVY4JKBX',
  'sodaBNB:CCXTXZAFLVNTMORVWYB6BGL7YEW3U3ONDAL2FGBRGDUQH7AGANVQPRS6',
  'ETH:CCC6TZWLAHZT2NRVEEOZRPVLUKWVJVKZ3TM347DCCO2QBWNAA5MHROSJ',
  'BTC:CBSKI7SY2AP6IIN7IBROZP2CJES67ARMHQYZWT7A7PKH67KGDK2DIRMA',
  'BNB:CC6C3QCSK3WYM2ZENQ5MHA3QPNAKYOZFAGWH5PPU3MVDE3C2YNS7CHMF',
  'SOL:CB5YRZTKA37DND672WZZXI3BQ66P4PQEJ6VQA3TDG2YLUAGADBP2VCUR',
  'SUI:CBAIKWGVYLCCXGW3CSIXE7JCNNVLBAA6UWMOHMEI5FO4UEXB3BZBMT2W',
  'AVAX:CC246EHXEDAC7ASKQ7SIFAJCBVDTV35EH4I75KM4ZELVRH5YJFRABWIW',
  'INJ:CATSVDWZE26QQLX552CMFJHO2MXDEXM7NSW32WP5FU2FFURNAFEUQSAO',
  'POL:CBEFOLE2WVJDQ2O2S3HHV6VTUE5RU4DTLSMMRBSB4AWGJPXBWFKK2PKW',
  'HYPE:CDOQFNKW6B3PBPTLNRQSQVAYUA7HFWGGR7TB5BC5PMZ4HU2M2XGPMGTE',
  'NEAR:CCOJZW4X77T4DNJLV7F6DWKTHDWUS7MRFBZP6BZXT3ZYQFMYDVFVS4EK',
  'USDS:CC552JLYIJROE24VZFSMO7GBKQOOIQ6R52E3VQSQYC7NMFYAVMC7GQHS',
];

const LEGACY_MONEY_MARKET_HEDERA: readonly string[] = [
  'bnUSD:0x0000000000000000000000000000000000a0286a',
  'SODA:0x0000000000000000000000000000000000a02869',
  'USDC:0x000000000000000000000000000000000006f89a',
  'ETH:0x0000000000000000000000000000000000a4e7fa',
  'BTC:0x0000000000000000000000000000000000a4e800',
  'BNB:0x0000000000000000000000000000000000a4e801',
  'SOL:0x0000000000000000000000000000000000a4e802',
  'SUI:0x0000000000000000000000000000000000a4e803',
  'AVAX:0x0000000000000000000000000000000000a4e804',
  'INJ:0x0000000000000000000000000000000000a4e805',
  'POL:0x0000000000000000000000000000000000a4e806',
  'HYPE:0x0000000000000000000000000000000000a4e808',
  'NEAR:0x0000000000000000000000000000000000a4e809',
  'USDS:0x0000000000000000000000000000000000a4e80a',
  'XLM:0x0000000000000000000000000000000000a4e810',
];

// Plain swap tokens listed after the equities (sodax-solver-v2#1063).
const STELLAR_APPENDED = [
  'EURC:CDTKPWPLOURQA2SGTKTUQOWRCBZEORB4BWBOMJ3D3ZTQQSGE5F6JBQLV',
  'ANT:CCGK5VR4BROZDQPYXEPQPQ6B67PBI2XUKO4V34R7QILXXO3Z2YMOT5AC',
];
const HEDERA_APPENDED = ['ANT:0x0000000000000000000000000000000000a747a0'];
const ROBINHOOD_APPENDED = ['PONS:0x39dBED3a2bd333467115dE45665cC57F813C4571'];
// Vaults listed on Sonic after the equity batch, in the order they are appended.
const SONIC_APPENDED_VAULTS = ['ANT', 'sodaADA', 'sodaXRP', 'sodaRLUSD', 'sodaZEC', 'sodaTON'] as const;

const keysOf = (ids: readonly string[]): string[] => ids.map(id => id.slice(0, id.indexOf(':')));

const identify = (tokens: readonly XToken[]): string[] => tokens.map(token => `${token.symbol}:${token.address}`);

const equityIds = (registry: Record<(typeof EQUITY_SYMBOLS)[number], XToken>): string[] =>
  EQUITY_SYMBOLS.map(symbol => `${symbol}:${registry[symbol].address}`);

describe('legacy hub vault registries are unchanged prefixes', () => {
  it('HubVaultSymbols contains exactly the canonical vault keys', () => {
    expect([...HubVaultSymbols].sort()).toEqual(Object.keys(SodaTokens).sort());
  });

  it('HubVaultSymbols preserves the legacy order before the appended vaults', () => {
    const prefix = [...LEGACY_HUB_VAULT_SYMBOLS, ...EQUITY_SYMBOLS];
    expect(HubVaultSymbols.slice(0, prefix.length)).toEqual(prefix);
  });

  it('SodaTokens keys preserve the legacy order before the appended vaults', () => {
    const prefix = [...LEGACY_SODA_TOKEN_KEYS, ...EQUITY_SYMBOLS];
    expect(Object.keys(SodaTokens).slice(0, prefix.length)).toEqual(prefix);
  });
});

describe('legacy spoke registries are unchanged prefixes', () => {
  it('stellarSupportedTokens', () => {
    expect(Object.keys(stellarSupportedTokens)).toEqual([
      ...LEGACY_STELLAR_TOKEN_KEYS,
      ...EQUITY_SYMBOLS,
      ...keysOf(STELLAR_APPENDED),
    ]);
  });

  it('hederaSupportedTokens', () => {
    expect(Object.keys(hederaSupportedTokens)).toEqual([
      ...LEGACY_HEDERA_TOKEN_KEYS,
      ...EQUITY_SYMBOLS,
      ...keysOf(HEDERA_APPENDED),
    ]);
  });

  it('robinhoodSupportedTokens', () => {
    const prefix = [...LEGACY_ROBINHOOD_TOKEN_KEYS, ...EQUITY_SYMBOLS, ...keysOf(ROBINHOOD_APPENDED)];
    expect(Object.keys(robinhoodSupportedTokens).slice(0, prefix.length)).toEqual(prefix);
  });

  it('Stellar trustline configs', () => {
    const codes = spokeChainConfig[ChainKeys.STELLAR_MAINNET].trustlineConfigs.map(config => config.assetCode);
    expect(codes).toEqual([...LEGACY_STELLAR_TRUSTLINE_CODES, ...EQUITY_SYMBOLS, ...keysOf(STELLAR_APPENDED)]);
  });
});

describe('legacy production swap sequences are unchanged prefixes', () => {
  // LsodaTokens stays a spread in the source, so derive it here rather than pinning literals —
  // a new leverage vault is not a change to the legacy prefix this fixture guards.
  it('Sonic — legacy spoke tokens and vaults keep their order, equity vaults follow', () => {
    expect(identify(swapSupportedTokens[ChainKeys.SONIC_MAINNET])).toEqual([
      ...LEGACY_SWAP_SONIC_PREFIX,
      ...identify(Object.values(LsodaTokens)),
      ...equityIds(SodaTokens),
      ...identify(SONIC_APPENDED_VAULTS.map(symbol => SodaTokens[symbol])),
    ]);
  });

  it('Stellar', () => {
    expect(identify(swapSupportedTokens[ChainKeys.STELLAR_MAINNET])).toEqual([
      ...LEGACY_SWAP_STELLAR,
      ...equityIds(stellarSupportedTokens),
      ...STELLAR_APPENDED,
    ]);
  });

  it('Hedera', () => {
    expect(identify(swapSupportedTokens[ChainKeys.HEDERA_MAINNET])).toEqual([
      ...LEGACY_SWAP_HEDERA,
      ...equityIds(hederaSupportedTokens),
      ...HEDERA_APPENDED,
    ]);
  });

  it('Robinhood', () => {
    const prefix = [...LEGACY_SWAP_ROBINHOOD, ...equityIds(robinhoodSupportedTokens), ...ROBINHOOD_APPENDED];
    expect(identify(swapSupportedTokens[ChainKeys.ROBINHOOD_MAINNET]).slice(0, prefix.length)).toEqual(prefix);
  });
});

// Money market equity reserves, appended after the legacy lists in this order.
const MONEY_MARKET_EQUITY_SYMBOLS = [
  'AAPL',
  'MSFT',
  'NVDA',
  'GOOGL',
  'AMZN',
  'META',
  'TSLA',
  'SPCX',
  'SPY',
  'QQQ',
  'GLD',
] as const satisfies readonly (typeof EQUITY_SYMBOLS)[number][];

const moneyMarketEquityIds = (registry: Record<(typeof EQUITY_SYMBOLS)[number], XToken>): string[] =>
  MONEY_MARKET_EQUITY_SYMBOLS.map(symbol => `${symbol}:${registry[symbol].address}`);

describe('money market keeps its legacy lists and appends only the listed equity reserves', () => {
  it('Sonic supported tokens: all 28 legacy entries unchanged, then the equity vaults and the ZEC, ADA, TRX and TON vaults', () => {
    expect(identify(moneyMarketSupportedTokens[ChainKeys.SONIC_MAINNET])).toEqual([
      ...LEGACY_MONEY_MARKET_SONIC,
      ...moneyMarketEquityIds(SodaTokens),
      // The ZEC vault, a reserve since Zcash joined as a money-market spoke.
      'sodaZEC:0xf54339b1df8d9cebf69665fdf002310a4f2fe9ee',
      'sodaADA:0xa3e161c014b6285f06425f9fd78aa83b60c1ab9e',
      'sodaTRX:0x40931ea2e572bd298c371ea4312ca58db2c3b646',
      'sodaTON:0x817137fcddde07b2f662ccaa6550257cfca6445e',
    ]);
  });

  it('reserve assets: legacy reserves unchanged, then the equity vaults and the ZEC, ADA, TRX and TON vaults', () => {
    // hubConfig.bnUSD is appended after the hub vaults, so it stays last of the legacy list; later reserves follow it.
    expect(LEGACY_MONEY_MARKET_RESERVE_ASSETS.at(-1)).toBe(hubConfig.bnUSD);
    expect(APPENDED_MONEY_MARKET_RESERVE_ASSETS).toEqual([
      spokeChainConfig[ChainKeys.XRP_MAINNET].supportedTokens.XRP.vault,
    ]);
    expect([...moneyMarketReserveAssets]).toEqual([
      ...LEGACY_MONEY_MARKET_RESERVE_ASSETS.slice(0, -1),
      ...MONEY_MARKET_EQUITY_SYMBOLS.map(symbol => SodaTokens[symbol].address),
      '0xf54339b1df8d9cebf69665fdf002310a4f2fe9ee',
      '0xa3e161c014b6285f06425f9fd78aa83b60c1ab9e',
      '0x40931ea2e572bd298c371ea4312ca58db2c3b646',
      '0x817137fcddde07b2f662ccaa6550257cfca6445e',
      hubConfig.bnUSD,
      ...APPENDED_MONEY_MARKET_RESERVE_ASSETS,
    ]);
  });

  it.each([
    ['Robinhood', ChainKeys.ROBINHOOD_MAINNET, robinhoodSupportedTokens, LEGACY_MONEY_MARKET_ROBINHOOD],
    ['Stellar', ChainKeys.STELLAR_MAINNET, stellarSupportedTokens, LEGACY_MONEY_MARKET_STELLAR],
    ['Hedera', ChainKeys.HEDERA_MAINNET, hederaSupportedTokens, LEGACY_MONEY_MARKET_HEDERA],
  ] as const)('%s: legacy entries unchanged, then the equity tokens backed by their money market vaults', (_name, chainKey, registry, legacy) => {
    expect(identify(moneyMarketSupportedTokens[chainKey])).toEqual([...legacy, ...moneyMarketEquityIds(registry)]);
    for (const symbol of MONEY_MARKET_EQUITY_SYMBOLS) {
      expect(registry[symbol].vault).toBe(SodaTokens[symbol].address);
    }
  });
});
