import { setSourceAccount } from "../util/operations.js";
import { Operation } from "../../xdr/generated/operation.js";
import { OperationBody } from "../../xdr/generated/operation-body.js";
import {
  EndSponsoringFutureReservesOpts,
  OperationAttributes,
} from "./types.js";

/**
 * Create an "end sponsoring future reserves" operation.
 * @param opts - Options object
 *   - `source`: The source account for the operation. Defaults to the transaction's source account.
 *
 * @example
 * ```ts
 * const op = Operation.endSponsoringFutureReserves();
 * ```
 *
 */
export function endSponsoringFutureReserves(
  opts: EndSponsoringFutureReservesOpts = {},
): Operation {
  const opAttributes: OperationAttributes = {
    sourceAccount: null,
    body: OperationBody.endSponsoringFutureReserves(),
  };
  setSourceAccount(opAttributes, opts);

  return new Operation(opAttributes);
}
