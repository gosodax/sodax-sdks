/** Injective networks SODAX can target. Upstream also lists devnets, k8s, load-balanced and legacy networks. */
export const Network = {
  Mainnet: 'mainnet',
  MainnetSentry: 'mainnetSentry',
  Testnet: 'testnet',
  TestnetSentry: 'testnetSentry',
} as const;

export type Network = (typeof Network)[keyof typeof Network];

export type NetworkEndpoints = {
  /** Indexer API */
  indexer: string;
  /** Sentry gRPC */
  grpc: string;
  /** LCD */
  rest: string;
  /** Tendermint */
  rpc: string;
  cacheGrpc?: string;
  cacheRest?: string;
  chronos?: string;
  /** Web3Gateway (fee delegation) */
  web3gw?: string;
  explorer?: string;
  chart?: string;
};

const mainnetSentry: NetworkEndpoints = {
  indexer: 'https://sentry.exchange.grpc-web.injective.network',
  grpc: 'https://sentry.chain.grpc-web.injective.network',
  rpc: 'https://sentry.tm.injective.network',
  rest: 'https://sentry.lcd.injective.network',
  chronos: 'https://sentry.exchange.grpc-web.injective.network',
  explorer: 'https://k8s.global.mainnet.explorer.grpc-web.injective.network',
  cacheGrpc: 'https://sentry.chain.grpc-web.injective.network',
  cacheRest: 'https://staging.gateway.grpc-web.injective.network',
  web3gw: 'https://sentry.exchange.grpc-web.injective.network',
  chart: 'https://tc-charts.mainnet.injective.network',
};

const testnetSentry: NetworkEndpoints = {
  indexer: 'https://testnet.sentry.exchange.grpc-web.injective.network',
  grpc: 'https://testnet.sentry.chain.grpc-web.injective.network',
  rpc: 'https://testnet.sentry.tm.injective.network',
  rest: 'https://testnet.sentry.lcd.injective.network',
  chronos: 'https://testnet.sentry.exchange.grpc-web.injective.network',
  explorer: 'https://k8s.testnet.explorer.grpc-web.injective.network',
  cacheGrpc: 'https://testnet.sentry.chain.grpc-web.injective.network',
  cacheRest: 'https://testnet.sentry.exchange.grpc-web.injective.network',
  web3gw: 'https://testnet.sentry.exchange.grpc-web.injective.network',
  chart: 'https://tc-charts.testnet.injective.network',
};

export const getNetworkEndpoints = (network: Network): NetworkEndpoints => {
  switch (network) {
    case Network.Mainnet:
    case Network.MainnetSentry:
      return { ...mainnetSentry };
    case Network.Testnet:
    case Network.TestnetSentry:
      return { ...testnetSentry };
    default:
      throw new Error(`Unknown network: ${network satisfies never}`);
  }
};
