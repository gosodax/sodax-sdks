import { Buffer } from 'buffer';
import { PublicKey, type PublicKeyLike } from '@sodax/solana-sdk';

export const ConnectionConfigPDA = {
  config(programId: PublicKeyLike) {
    const [pda, bump] = PublicKey.findProgramAddressSync([Buffer.from('config')], programId);

    return { bump, pda };
  },
};

export const AssetManagerPDA = {
  config(programId: PublicKeyLike) {
    const [pda, bump] = PublicKey.findProgramAddressSync([Buffer.from('config-seed')], programId);

    return { bump, pda };
  },

  vault_token(programId: PublicKeyLike, mint: PublicKeyLike) {
    const [pda, bump] = PublicKey.findProgramAddressSync([Buffer.from('vault_seed'), mint.toBytes()], programId);

    return { bump, pda };
  },

  vault_native(programId: PublicKeyLike) {
    const [pda, bump] = PublicKey.findProgramAddressSync([Buffer.from('vault_native')], programId);

    return { bump, pda };
  },

  authority(programId: PublicKeyLike) {
    const [pda, bump] = PublicKey.findProgramAddressSync([Buffer.from('dapp_authority')], programId);

    return { bump, pda };
  },
};
