import OriginBigNumber from "bignumber.js";

// SODAX: bignumber.js 9 (the repo's version) has no `STRICT`; `DEBUG` is its throw-on-bad-input switch, as in stellar-base 15.
const BigNumber = OriginBigNumber.clone();
BigNumber.DEBUG = true;

export default BigNumber;
export type BigNumber = OriginBigNumber;
