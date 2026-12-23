// Lets tsup's declaration bundler, which ignores `exports`, inline the `./rpc` subpath's types.
export * from './dist/rpc.js';
