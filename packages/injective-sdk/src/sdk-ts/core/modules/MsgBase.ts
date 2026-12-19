/** The message shapes the transaction builder and the broadcasters need from a Cosmos message. */
export abstract class MsgBase<Params, Proto extends object, Amino extends object> {
  params: Params;

  constructor(params: Params) {
    this.params = params;
  }

  public abstract toProto(): Proto;

  public abstract toDirectSign(): { type: string; message: Proto };

  public abstract toAmino(): { type: string; value: Amino };

  public abstract toBinary(): Uint8Array;

  /** JSON shape the Injective Web3Gateway expects (`@type` plus the amino value). */
  public abstract toWeb3Gw(): Amino & { '@type': string };

  public toWeb3(): Amino & { '@type': string } {
    return this.toWeb3Gw();
  }
}
