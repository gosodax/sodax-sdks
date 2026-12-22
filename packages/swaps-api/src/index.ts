export { SwapsApi } from './client.js';
export { SwapsApiError } from './errors.js';
export type { SwapsApiErrorCode, SwapsApiErrorContext } from './errors.js';
export type { SwapsApiConfig } from './config.js';
export { API_KEY_VERIFICATION_UNAVAILABLE_MESSAGE } from './http.js';

export type { ISwapsApiV2 } from '@sodax/types';

// Exposed for @sodax/sdk's leverage-yield feature: its deposits and withdrawals are swaps, so it reuses these shapes.
export {
  GetIntentResponseSchema as IntentResponseSchema,
  IntentExtraDataResponseSchema as RelayExtraDataResponseSchema,
  makeCreateIntentResponseSchema,
  makeApproveResponseSchema,
  makeQuoteResponseSchema,
  makeCancelIntentResponseSchema,
  DeadlineResponseSchema,
  AllowanceCheckResponseSchema,
  SubmitIntentResponseSchema,
  StatusResponseSchema,
  IntentHashResponseSchema,
  IntentPacketResponseSchema,
  IntentStateSchema,
  GasEstimateResponseSchema,
  FeeResponseSchema,
  SubmitTxResponseSchema,
  SubmitTxStatusResponseSchema,
} from './schemas.js';
export { rawTxSchemaForChainKey } from './rawTxSchemas.js';
