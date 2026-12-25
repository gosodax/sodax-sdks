---
'@sodax/sdk': patch
---

Write the address, recipient and token bytes of every chain type in the code every app loads, without the chain's library, and run the recipient checks and the MPC relay hub release from there. Results and requests are the same as before, held against results recorded from the libraries. `reverseEncodeAddress` for Stacks now throws on bytes that are not a Stacks address.
