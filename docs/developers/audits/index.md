---
title: SODAX Security Audits
sidebarTitle: Audits
description: SODAX security audits by Sherlock and Hashlock, covering the core EVM contracts, the Sui, Solana, Stellar, NEAR and Stacks spokes, the intent relay, the MPC relay and the LST vault, with links to every final report.
icon: shield-halved
---

## Has SODAX been audited?

Yes. Sherlock and Hashlock have audited the SODAX core EVM contracts, the Sui, Solana, Stellar, NEAR and Stacks spokes, the off-chain intent relay, the MPC relay and the LST vault. Every final report is public in the [sodax-sdks Audits folder](https://github.com/gosodax/sodax-sdks/tree/main/Audits) and linked below.

## Which audit covers which part of SODAX?

Findings are counted as High / Medium / Low (Low includes informational). Sherlock reports list the audited repository and commit, and each one confirms that no finding was left unfixed or unacknowledged.

### Sherlock collaborative audits

| Report | Audited | Scope | Findings (H / M / L) |
| --- | --- | --- | --- |
| [MPC relay](https://github.com/gosodax/sodax-sdks/blob/main/Audits/2026_11_24_Final_Sodax_Collaborative_Audit_Report_1795541183.pdf) | 28 Oct – 8 Nov 2026 | NEAR bridge contract and the off-chain MPC relay (deposit and withdrawal API, verifiers, coordinator, per-chain executors) for EVM, Tron, TON, Zcash, XRP Ledger and Cardano | 2 / 29 / 41 |
| [LST leverage vault](https://github.com/gosodax/sodax-sdks/blob/main/Audits/2026.05.29%20-%20Final%20-%20Sodax%20Collaborative%20Audit%20Report%20Sherlock.pdf) | 26 – 29 May 2026 | LST vault on Sonic that loops a liquid staking token through the SODAX money market | 0 / 3 / 3 |
| [Stacks spoke](https://github.com/gosodax/sodax-sdks/blob/main/Audits/2026.02.26%20-%20Final%20-%20Sodax%20Collaborative%20Audit%20Report%201772065303.pdf) | 9 – 18 Feb 2026 | Stacks (Clarity) relay connection, spoke asset manager and rate limiter contracts | 4 / 6 / 21 |
| [NEAR spoke](https://github.com/gosodax/sodax-sdks/blob/main/Audits/Final%20Report-%20Near%20Sodax%20contracts%20audit.pdf) | 11 – 15 Nov 2025 | NEAR relay connection, asset manager and rate limiter contracts | 2 / 7 / 8 |
| [Intent relay](https://github.com/gosodax/sodax-sdks/blob/main/Audits/2025_11_12_Final_Sodax_Relay_Audit_Report_1762953394%20(1).pdf) | 27 Oct – 3 Nov 2025 | Off-chain intent relay that validates, signs and executes cross-chain messages | 2 / 4 / 3 |
| [Core EVM contracts](https://github.com/gosodax/sodax-sdks/blob/main/Audits/2025.08.01%20-%20Final%20-%20Sodax%20Collaborative%20Audit%20Report%201754078902%20(1)%20(1).pdf) | 14 – 19 Jul 2025 | EVM relay connection, wallet abstraction, asset manager and rate limiter contracts | 3 / 9 / 5 |

### Hashlock audits

| Report | Audited | Scope | Findings (H / M / L) |
| --- | --- | --- | --- |
| [Sui spoke](https://github.com/gosodax/sodax-sdks/blob/main/Audits/Sodax%20(Sui)%20Smart%20Contract%20Audit%20Report%20-%20Final%20Report%20v2%20(1).pdf) | Aug 2025 | Sui spoke contracts | 0 / 1 / 5, all resolved |
| [Solana spoke](https://github.com/gosodax/sodax-sdks/blob/main/Audits/Sodax%20(Solana)%20Smart%20Contract%20Audit%20Report%20-%20Final%20Report%20v2%20(1).pdf) | Aug 2025 | Solana spoke programs | 2 / 2 / 9, 9 resolved and 4 acknowledged |
| [Stellar (Soroban) spoke](https://github.com/gosodax/sodax-sdks/blob/main/Audits/SODAX_Soroban_Smart_Contract_Audit_Report_Final_Report%20(2)%20(1).pdf) | Aug 2025 | Stellar Soroban spoke contracts | 0 / 3 / 5, 4 resolved and 4 acknowledged |

Hashlock rated each of the three spokes "Secure".

Cross-network message delivery: [SODAX Scan](https://sodaxscan.com).
