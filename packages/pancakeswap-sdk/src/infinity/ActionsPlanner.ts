import { type Address, concat, encodeAbiParameters, type Hex, parseAbiParameters, toHex, zeroAddress } from 'viem';
import { ACTIONS_ABI } from './actionsAbiParameters.js';
import { ACTIONS } from './constants.js';
import type { PoolKey } from './types.js';

type ActionParams<A extends ACTIONS> = Parameters<typeof encodeAbiParameters<(typeof ACTIONS_ABI)[A]>>[1];

type Plan = { action: ACTIONS; param: Hex };

/** Builds the `abi.encode(bytes actions, bytes[] params)` payload of `modifyLiquidities`. */
export class ActionsPlanner {
  private plans: Plan[] = [];

  public add<A extends ACTIONS>(action: A, param: ActionParams<A>): void {
    this.plans.push({ action, param: encodeAbiParameters(ACTIONS_ABI[action], param) });
  }

  public encode(): Hex {
    const encodeAbi = parseAbiParameters('bytes, bytes[]');
    const actions = concat(this.plans.map(plan => toHex(plan.action, { size: 1 })));
    return encodeAbiParameters(encodeAbi, [actions, this.plans.map(plan => plan.param)]);
  }

  public finalizeModifyLiquidityWithClose(poolKey: PoolKey<'CL'>): Hex {
    this.add(ACTIONS.CLOSE_CURRENCY, [poolKey.currency0]);
    this.add(ACTIONS.CLOSE_CURRENCY, [poolKey.currency1]);
    return this.encode();
  }

  /** Pays both currencies from the caller; used for increase liquidity and mint. */
  public finalizeModifyLiquidityWithSettlePair(poolKey: PoolKey<'CL'>, sweepRecipient: Address): Hex {
    this.add(ACTIONS.SETTLE_PAIR, [poolKey.currency0, poolKey.currency1]);
    if (poolKey.currency0 === zeroAddress) {
      this.add(ACTIONS.SWEEP, [poolKey.currency0, sweepRecipient]);
    }
    return this.encode();
  }
}
