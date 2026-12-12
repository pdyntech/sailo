# Sailo

<p align="center">
  <img src="docs/sailo-logo.png" alt="Sailo logo: Move Freight. Unlock Capital." width="560" />
</p>

<p align="center">
  <img alt="Hackathon" src="https://img.shields.io/badge/Velo_×_Noir-Agentic_Payments-F57C00?style=for-the-badge&labelColor=0B3D3B" />
  <a href="https://stellar.org/"><img alt="Stellar Testnet" src="https://img.shields.io/badge/Stellar-Testnet-7D00FF?logo=stellar&logoColor=white&style=for-the-badge&labelColor=0B3D3B" /></a>
  <a href="https://github.com/noirx402/noir"><img alt="Noir agent-sdk" src="https://img.shields.io/badge/Noir-agent--sdk_0.3.0-111111?style=for-the-badge&labelColor=0B3D3B" /></a>
  <a href="https://velo-build.dev"><img alt="Velo SDK" src="https://img.shields.io/badge/Velo-Checkout-0EA5E9?style=for-the-badge&labelColor=0B3D3B" /></a>
  <img alt="Spending limit" src="https://img.shields.io/badge/Agent_limit-880_XLM_per_payment-15803D?style=for-the-badge&labelColor=0B3D3B" />
</p>

<p align="center">
  <img alt="Node 24" src="https://img.shields.io/badge/Node_24-TypeScript-3178C6?logo=typescript&logoColor=white&style=flat-square" />
  <img alt="Frontend" src="https://img.shields.io/badge/Frontend-No_build_step-8E44AD?style=flat-square" />
  <img alt="Gemini or Claude" src="https://img.shields.io/badge/Agent-Gemini_or_Claude-4285F4?style=flat-square" />
  <img alt="Vercel" src="https://img.shields.io/badge/Vercel-Deployed-000000?logo=vercel&logoColor=white&style=flat-square" />
  <img alt="Vitest" src="https://img.shields.io/badge/Vitest-141_passing-6DA544?logo=vitest&logoColor=white&style=flat-square" />
  <img alt="Advance" src="https://img.shields.io/badge/Advance-85%25_at_departure-16A34A?style=flat-square" />
  <img alt="Escrow" src="https://img.shields.io/badge/Escrow_after_settlement-0_XLM-0E7490?style=flat-square" />
</p>

> **Freight advances for island shipping lines, guarded by an AI that can't exceed its limit.** Ships get 85% of a freight invoice the day they sail. The agent decides when to pay; the chain caps every payment.

**Live app:** https://sailo.pdyntech.com · **Live demo:** https://sailo.pdyntech.com/app · **Demo video (2 min):** [Watch on Google Drive](https://drive.google.com/file/d/1Cr3ncFfuCpBHOgGlcBWTrQGCC-COpCrC/view?usp=share_link)

**Jump to:** [Architecture](#system-architecture) · [How it works](#how-it-works) · [Feature set](#current-feature-set) · [Business rules](#business-rules) · [Noir](#noir-integration) · [Velo](#velo-integration) · [Testnet proof](#testnet-proof) · [Tech stack](#tech-stack) · [Project map](#project-map) · [Run locally](#run-locally) · [Testing](#testing) · [Deploy](#deploy) · [Docs](#docs)

Sailo turns a freight invoice into a bounded escrow on Stellar. An investor funds 85% of it, an AI agent releases the money once the ship is under way, and the cargo owner pays at the end through a normal Velo checkout. The agent then repays the investor, returns the reserve to the shipowner and takes a 0.5% fee. Every payout passes through Noir's on-chain spending policy, which refuses any single payment above the limit.

**Testnet prototype. The shipper, vessel and debtor are fictional, and ship positions are simulated. Not financial advice.**

![Sailo demo: a 1,000 XLM safety test refused by the 880 XLM limit](docs/screenshots/demo-overspend-blocked.png)

## Team

Built for the **Velo × Noir Agentic Payment Hackathon**.

| Member | GitHub | Discord | Role |
| --- | --- | --- | --- |
| Helena | [@helenaherrero515](https://github.com/helenaherrero515) | `haenlenaeean` | Fullstack Developer and DevOps |
| Ethan | [@thanreiz](https://github.com/thanreiz) | `perrytot_` | Blockchain Developer |
| Dia Aviles | [@krstndiane](https://github.com/krstndiane) | `kirs6103` | Project Manager and Frontend Developer |

## Problem

Philippine inter-island shipping lines pay for fuel, port dues and crew **before** they leave port. The cargo owners they carry for pay **60 to 90 days** later. Small operators fill that gap with slow bank factoring or expensive informal loans. Lenders hold back because a paper waybill can be pledged twice, and nobody can easily confirm the cargo arrived.

## Solution

One escrow per invoice, with an agent that decides and a chain that limits.

- **The invoice becomes a device.** Its e-Waybill hash is registered on Noir's `device_registry`, and a second registration of the same hash is rejected on-chain.
- **An investor funds 85%.** The shipowner is paid the day the vessel sails.
- **Delivery is proven.** The agent signs a berthing attestation when the ship sits inside the Cebu port geofence.
- **The cargo owner pays through Velo.** A verified webhook triggers settlement.

| Step | From → To | Demo ₱ | XLM |
| :-- | :-- | --: | --: |
| LP funds escrow | LP → escrow | 850,000 | 850 |
| Advance | escrow → shipowner | 850,000 | 850 |
| Debtor pays | debtor → Velo → treasury → escrow | 1,000,000 | 1,000 |
| LP repayment | escrow → LP | 880,000 | 880 |
| Reserve rebate | escrow → shipowner | 115,000 | 115 |
| Protocol fee | escrow → treasury | 5,000 | 5 |
| **Check** | `balanceOf(invoice)` after settlement | **0** | **0** |

Demo amounts use a fixed rate of **1 XLM = ₱1,000**. The investor puts in 85% and earns 3% of face value, a 3.53% return over 60 days (illustrative, not guaranteed).

## Agent Promise

- **It can't exceed its limit on a payment.** Noir refuses any single payout above 880 XLM before a transaction is sent or a fee is paid.
- **It can't choose a wallet.** The model works with roles (`SHIPOWNER`, `LP`, `TREASURY`). Code maps roles to stored wallets and recomputes every amount.
- **It can say no, but not invent a yes.** The model can hold a payout the rules allow. It can never approve one the rules don't.
- **It stops when something doesn't match.** Any mismatch or refusal becomes a `HOLD` that reports what already landed.
- **It doesn't pay twice.** One payment in flight per agent, webhooks de-duplicated by delivery ID, and interrupted payouts resume from the escrow balance.

## System Architecture

```mermaid
flowchart TB
  subgraph clients["Who uses it"]
    SO["Shipowner"]
    INV["Investor"]
    DEB["Cargo owner"]
    OPS["Operator<br/>live demo at /app"]
  end

  subgraph server["apps/server - one Node process"]
    API["HTTP API + live event stream"]
    AIS["AIS simulator<br/>berthing rule"]
    AG["Settlement agent<br/>rules, then Gemini or Claude"]
    EX["Executor<br/>validate, gate, recompute"]
    WH["/api/webhooks/velo"]
    NC["NoirAgentClient<br/>@noirx402/agent-sdk"]
  end

  subgraph stellar["Stellar Testnet - Noir contracts"]
    DR["device_registry"]
    AR["agent_registry<br/>880 XLM per payment"]
    PE["payment_escrow"]
  end

  VELO["Velo hosted checkout"]

  SO --> API
  INV --> API
  OPS --> API
  DEB --> VELO
  API -->|"checkout session"| VELO
  VELO -->|"signed webhook"| WH
  WH --> API
  AIS --> AG
  API --> AG
  AG --> EX
  EX --> NC
  NC --> DR
  NC --> AR
  NC --> PE
```

### From invoice to settlement

```mermaid
sequenceDiagram
  participant S as Shipowner
  participant I as Investor
  participant A as Agent
  participant N as Noir on Stellar
  participant V as Velo
  participant C as Cargo owner

  S->>N: Register invoice, set 880 XLM limit
  I->>N: Fund escrow with 850 XLM
  A->>A: Ship under way? Rules, then PROCEED or HOLD
  A->>N: Authorize 850 XLM to shipowner
  A->>A: Ship berthed in Cebu, sign delivery proof
  C->>V: Pay the invoice
  V->>A: Signed webhook, status checked
  Note over A,N: Treasury funds 1,000 XLM into escrow
  A->>N: Safety test, 1,000 XLM in one payment
  N-->>A: Refused, over_limit
  A->>N: Authorize 880, 115 and 5 XLM
  Note over N: Payees claim, escrow is 0
```

### Invoice status

```mermaid
stateDiagram-v2
  [*] --> DRAFT
  DRAFT --> TOKENIZED: register invoice
  TOKENIZED --> FUNDED: investor funds 85%
  FUNDED --> ADVANCED: ship under way, agent pays
  ADVANCED --> IN_TRANSIT: voyage continues
  IN_TRANSIT --> BERTHED: inside Cebu geofence
  BERTHED --> PAID: verified payment
  PAID --> SETTLED: agent splits the money
  FUNDED --> HOLD: advance held
  PAID --> HOLD: settlement held
  HOLD --> FUNDED: ops releases
  HOLD --> PAID: ops releases
  state "DEFAULT" as Defaulted
  BERTHED --> Defaulted: cargo owner never pays
  SETTLED --> [*]
  Defaulted --> [*]
```

The diagram shows the main path. In the demo, an operator can trigger `DEFAULT` from any funded stage.

## How It Works

1. **Register.** The shipowner submits the waybill. Its hash goes on-chain, and the agent gets a policy: 880 XLM per payment, XLM only, with an expiry.
2. **Fund.** The investor locks 850 XLM in the invoice's escrow.
3. **Advance.** When AIS shows the ship under way, [`propose`](apps/server/src/agent.ts#L69) checks the rules and [`decide`](apps/server/src/agent.ts#L264) asks the model to **PROCEED** or **HOLD**. If it proceeds, the shipowner gets 850 XLM.
4. **Deliver.** Inside the 800 m Cebu geofence, at 0.5 knots or less for three readings, the agent signs a proof of delivery.
5. **Pay.** The cargo owner pays through Velo. The webhook signature, amount and payment status are checked before the treasury funds the escrow.
6. **Test the limit.** The demo tries one 1,000 XLM payout. Noir refuses it: no transaction, no fee.
7. **Settle.** The agent decides again, then pays the investor 880, the shipowner 115 and the treasury 5. Escrow ends at 0.

**When the agent should hesitate:** choose **Run: ship signal goes dark** on `/app`. AIS drops out for about 8 hours and the ship reappears about 14 km off its lane. Both are under the hard limits, so the rules alone would pay, and the model decides whether to hold. An operator can then [release](apps/server/src/demo.ts#L872) the hold, and the agent decides again with the review note. Without `LLM_API_KEY`, or if the model is unavailable or too slow, **the rules decide, and the decision record says so**.

## Current Feature Set

### Live demo (`/app`)

- Full run in one click, or step by step.
- Route bar, live map, spending-limit bar, the agent's checks and the invoice split on one screen.
- Scenarios: ship signal goes dark, overspend test, cargo owner never pays.
- Views for shipowner, investor, cargo owner and operator.
- Evidence for each decision, signed delivery proof, and a ledger linking every Testnet transaction to Stellar Expert.

### Role portal (`/`)

- Shipowners, investors and cargo owners sign up and share one ledger: tokenize, fund and pay invoices.
- Email verification, password reset and rate limits.
- Each shipowner and investor gets a custodial Testnet wallet. New invoices run on Stellar Testnet with the same agent and contracts; sample invoices for new accounts stay simulated and are labelled.

### What is real and what is simulated

| Real | Simulated |
| --- | --- |
| Noir contracts on Stellar Testnet | Ship positions (AIS) |
| Every escrow, authorize and claim | Fixed rate of 1 XLM = ₱1,000 |
| The per-payment limit | The cargo owner's payment in the one-click demo |
| Velo webhook signature check | The whole chain, only when the page says "Simulation mode" |

Velo pays the project's receiver address. The treasury then funds the invoice escrow from its own Testnet wallet.

## Business Rules

| Decision | Checked in code first | Payouts |
| --- | --- | --- |
| `ADVANCE` | Funded, escrow covers the advance, ship under way, `checkPayment` ok | Shipowner 85% |
| `SETTLE` | Verified payment for the exact amount, signed delivery proof, `checkPayment` ok for each payout | Investor 85% + 3%, treasury 0.5%, shipowner the rest |
| `HOLD` | A check fails, a hard limit is reached, or the model wants a review | None. Ops can release a judgment or hard-limit hold, but not a failed check |
| `DEFAULT` | Due date and grace passed with no payment | None. Ops revokes the agent and sweeps the escrow to the treasury |

| Rule | In short |
| --- | --- |
| Hard limits | AIS dark for over 12 hours, or over 50 km off the sea lane, is a hold. |
| Amounts | Integer math. Settlement must add up to the invoice exactly. |
| Berthing | Inside 800 m of the Cebu berth, at 0.5 knots or less, three readings in a row. |
| Duplicates | The same waybill hash can't be registered twice. |
| Default | In this prototype, the investor bears the loss, and the page says so. |
| Known limit | Noir's policy caps each payment and its expiry, not the payee or running total. The agent key stays on the server, and code picks payees by role. |

## Noir Integration


**SDK:** `@noirx402/agent-sdk` **0.3.0** (pinned). The agent touches the chain **only** through this SDK, on the deployed Testnet contracts from the SDK's built-in `TESTNET` config. No custom deployments.

| Contract | Testnet ID |
| :-- | :-- |
| `device_registry` | `CAC4KOLHDLDYDWBOKXNKRN5KVHO56PLOIFXDLTBUWGVN6GVDEB7FQHU5` |
| `agent_registry` | `CCMZDSPTLX7IIJWCYEUM5DJUHOSOYSTHGK777S2TXZWEMC5ZZGPJ3EBV` |
| `payment_escrow` | `CC7EAW5FNJEDBS7THM5IT6XIOHO4AOYMLXT3KSZ3HWUIKEACTW7E5BFS` |

All calls go through one wrapper, [`NoirAgentClient`](packages/agent/src/client.ts):

| Step | Method | Signer | Code |
| :-- | :-- | :-- | :-- |
| Asset (native XLM SAC) | `Asset.native().contractId(Networks.TESTNET)` | none | [client.ts#L10](packages/agent/src/client.ts#L10) |
| All writes | `sdk.execute(signer, op)` | varies | [client.ts#L77](packages/agent/src/client.ts#L77) |
| Register invoice as device | `registerDevice` | treasury | [client.ts#L83](packages/agent/src/client.ts#L83) |
| Set agent policy (cap, asset, expiry) | `registerAgent` | treasury | [client.ts#L87](packages/agent/src/client.ts#L87) |
| Fund escrow | `fundEscrow` | LP, then treasury | [client.ts#L99](packages/agent/src/client.ts#L99) |
| Pre-check | `checkPayment` | none (read) | [client.ts#L103](packages/agent/src/client.ts#L103) |
| Pay (pre-checked, returns the real refusal reason) | `authorizePayment` | **agent** | [client.ts#L120](packages/agent/src/client.ts#L120) |
| Collect | `claim` | shipowner / LP / treasury | [client.ts#L147](packages/agent/src/client.ts#L147) |
| Escrow balance | `balanceOf` | none (read) | [client.ts#L151](packages/agent/src/client.ts#L151) |
| Default: revoke agent + sweep | `unlinkDevice` | treasury | [client.ts#L160](packages/agent/src/client.ts#L160) |

Related code: the executor's [`execute`](packages/agent/src/executor.ts#L200), the over-limit [`runGuardrail`](packages/agent/src/guardrail.ts#L44), default recovery in [`recovery.ts`](packages/agent/src/recovery.ts), and a per-(device, agent) lock in [`mutex.ts`](packages/agent/src/mutex.ts) so the agent never has two payments in flight.

## Velo Integration


**SDK:** `@carts1024/velo-sdk` **0.1.0-alpha.4**, server side only.

| Feature | Code |
| :-- | :-- |
| Debtor checkout session (`velo.checkout.sessions.create`, asset `native`, idempotency key per invoice) | [`createCheckout`, velo.ts#L44](apps/server/src/velo.ts#L44) |
| Signed webhook verification (`Velo.webhooks.verify`, raw body, 300 s tolerance) | [`verifyWebhook`, velo.ts#L141](apps/server/src/velo.ts#L141) |
| Payment status (`velo.paymentIntents.retrieve`): before any money moves, the intent must be `paid` in the expected asset; Velo's amount wins over the webhook body | [`retrievePaymentStatus`, velo.ts#L101](apps/server/src/velo.ts#L101), checked in [webhooks.ts#L50](apps/server/src/webhooks.ts#L50) |
| Webhook route `POST /api/webhooks/velo` | [app.ts#L147](apps/server/src/app.ts#L147) |
| De-dupe by `x-velo-delivery`, match amount to the invoice, then treasury funds escrow | [`applyPayment`, demo.ts#L644](apps/server/src/demo.ts#L644) |

Without `VELO_API_KEY`, checkout is simulated and **labelled as simulated** in the UI. Without `VELO_WEBHOOK_SECRET`, only self-signed simulated deliveries pass verification.

## Testnet Proof

Every transaction below was made on Stellar Testnet through the Noir SDK by the same agent code the demo uses.

<p align="center">
  <a href="https://stellar.expert/explorer/testnet/tx/2c0cb3dc217caa3378e24958f6cae9941ca68c2bf845453aa193d0b2b09afdec"><img src="docs/screenshots/testnet-claim.png" alt="Stellar Expert: the investor's claim on the Noir payment escrow contract, signed by the investor wallet, status Successful, ledger 5604688" width="900"></a>
  <br><sub>End-to-end demo run on the live site (7 Nov 2026): the investor's 880 XLM settlement claim on the Noir payment escrow, signed by the investor and confirmed on Stellar Testnet (ledger 5604688, status Successful): <a href="https://stellar.expert/explorer/testnet/tx/2c0cb3dc217caa3378e24958f6cae9941ca68c2bf845453aa193d0b2b09afdec">2c0cb3dc…afdec</a>.</sub>
</p>

**Full loop, end to end (register → fund → advance → Velo payment → settle → claims)**

Recorded 7 Nov 2026 with the full demo run (`POST /api/run-demo`) in Testnet mode, using the same code as the live site. Agent wallet: [`GAP6Z…P5YV`](https://stellar.expert/explorer/testnet/account/GAP6ZDGBGPJMOYRJONXAEH5J334U5V3TR74LXRSDCWEY6NZY5ZLIP5YV).

| Step | Transaction |
| :-- | :-- |
| Invoice registered (`device_registry`) | [056d4274…aca2](https://stellar.expert/explorer/testnet/tx/056d4274e62c7f8bd9063c1506d7da5aa23509d0ca327150adbb10fd16a5aca2) |
| Agent policy, 880 XLM cap (`agent_registry`) | [d0dcb52b…5728](https://stellar.expert/explorer/testnet/tx/d0dcb52beb3df2bbfef044f376ff4a00bd3828fc533f4392f9526072a4255728) |
| Investor funds 850 XLM escrow | [e3bac447…3bdc](https://stellar.expert/explorer/testnet/tx/e3bac44782f0eb3845b57cef39ed9db1a0f056d1dc3cfad88dca012ba64f3bdc) |
| **🤖 Agent ADVANCE: authorizes 850 XLM → shipowner** | [8b8384d7…995c](https://stellar.expert/explorer/testnet/tx/8b8384d7a8e2212777a400b09fb55c70e1b176d7d67eb8fd4f9fc720cafd995c) |
| Shipowner claims the advance | [84962bc6…901c](https://stellar.expert/explorer/testnet/tx/84962bc6cf735326adfc28e7eb11e25d87bb0ad78580b12b9a5599cfda7c901c) |
| Treasury funds 1,000 XLM after the verified Velo webhook | [99d907da…a4f2](https://stellar.expert/explorer/testnet/tx/99d907dae85d80736f306b467d7b882cb5f527db78a47c3178db93a11214a4f2) |
| **🤖 Agent SETTLE: authorizes 880 XLM → investor** | [d2d0c38b…388f](https://stellar.expert/explorer/testnet/tx/d2d0c38b2f482af4cb25bc3b4df14dec4a932cfb198ff4a7cfec268d4869388f) |
| **🤖 Agent SETTLE: authorizes 115 XLM → shipowner** | [08d9f63b…91c5](https://stellar.expert/explorer/testnet/tx/08d9f63ba0430198e7281a9ada1960fb134f9aa630e64187208e8a641a4891c5) |
| **🤖 Agent SETTLE: authorizes 5 XLM → treasury** | [83177fb2…b773](https://stellar.expert/explorer/testnet/tx/83177fb2a9b0fc91eee8ff20f07e33a479e29c7b2d64ee944f22d6893ac4b773) |
| Investor claims | [2ecab943…fe00](https://stellar.expert/explorer/testnet/tx/2ecab94382baec3341199fa999122e7b465210fcf615493fbc4a9e76dc69fe00) |
| Shipowner claims | [6ace8dae…5de1](https://stellar.expert/explorer/testnet/tx/6ace8dae1716ff357b9a38a40f86b9d20a7a72fb3dab80917789605115d35de1) |
| Treasury claims | [de6a987b…f3a6](https://stellar.expert/explorer/testnet/tx/de6a987b74c94853d2ce393d2a0922717d88f1d3735daa5dfb67101b2bccf3a6) |

After the claims, `balanceOf(invoice)` is `0`. In the same run, the agent's 1,000 XLM over-cap payout was refused by `checkPayment` with `over_limit` (contract error `AgentNotAuthorized #3`), with no transaction sent and no fee paid.

An earlier lifecycle run and the default recovery run (agent revoked, escrow swept back) are in [docs/testnet-proof.md](docs/testnet-proof.md).

## Tech Stack

| Layer | Choice |
| --- | --- |
| Chain | Stellar Testnet, `@noirx402/agent-sdk` 0.3.0, `@stellar/stellar-sdk` 16.4.1 |
| Payments | `@carts1024/velo-sdk` 0.1.0-alpha.4, server only |
| Agent | Gemini over REST, or Claude through `@anthropic-ai/sdk` 1.3.0 |
| Server | Node 24, TypeScript with `tsx`, Server-Sent Events |
| Frontend | HTML, CSS and plain JavaScript, no build step |
| Accounts | scrypt passwords, HttpOnly session cookies, Nodemailer over SMTP |
| Storage | Redis (Upstash) on Vercel, JSON file locally |
| Hosting | Vercel |
| Tests | Vitest |

## Project Map

```text
noirxvelo/
├── apps/
│   ├── server/                 # One Node process: API, Velo webhook, agent runtime, static frontend
│   │   └── src/
│   │       ├── index.ts        # Long-running server entry (npm start)
│   │       ├── app.ts          # HTTP routes, SSE stream, /api/webhooks/velo
│   │       ├── vercel.ts       # Vercel function entry (same handler)
│   │       ├── demo.ts         # Invoice state machine and Run Demo loop
│   │       ├── agent.ts        # Decision policy (roles only) + LLM PROCEED/HOLD
│   │       ├── telemetry.ts    # AIS simulator and Cebu berthing rule
│   │       ├── velo.ts         # Velo checkout, payment status, webhook verification
│   │       ├── webhooks.ts     # POST /api/webhooks/velo: verify, confirm status, de-dupe, route
│   │       ├── simchain.ts     # In-memory contracts for labelled simulation mode
│   │       ├── site.ts         # Website API: auth, portal, enquiry/newsletter routes
│   │       ├── accounts.ts     # Accounts, sessions, verification, reset, rate limits
│   │       ├── portal.ts       # Shared role portal ledger (shipowner, investor, cargo owner)
│   │       ├── portal-chain.ts # Portal invoices on Stellar Testnet: jobs, agent payouts, exact resume
│   │       ├── wallets.ts      # Custodial Testnet wallets (AES-256-GCM), Friendbot top-ups, per-account lock
│   │       ├── kv.ts           # Shared Redis store and locks (Vercel)
│   │       ├── db.ts           # JSON store (data/sailo.json, git-ignored)
│   │       └── mailer.ts       # SMTP email (logs links in development)
│   └── web/                    # Static frontend (no build step)
│       ├── index.html          # Sailo landing page + portal (site.js, portal.js)
│       ├── app/index.html      # Live Testnet demo (/app)
│       └── assets/             # hero.jpg, voyage.jpg
├── packages/
│   ├── agent/                  # NoirAgentClient, executor, guardrail, recovery, mutex
│   └── shared/                 # Types, canonical waybill hash, payout math, seed data, store
├── scripts/
│   ├── provision.ts            # Creates and funds Testnet wallets into .env.local
│   ├── lifecycle.ts            # Full Noir lifecycle smoke test
│   ├── default-demo.ts         # Default + recovery on Testnet
│   └── spikes/                 # S2, S3, S8 live checks
├── docs/                       # spikes, Testnet proof, worklog, screenshots
├── PRD.md                      # Product requirements
├── .env.example
├── .nvmrc                      # Node 24.22.1
└── package.json                # npm workspaces: apps/*, packages/*
```

## Run Locally

Needs Node **24.22.1** (see `.nvmrc`; older Node can silently install the retired agent-sdk 0.2.0) and internet access to Stellar Testnet. No wallet extension needed.

```bash
git clone https://github.com/pdyntech/sailo.git
cd sailo
npm install
```
Once, to create and fund Testnet wallets in `.env.local`:
```bash
npm run provision
```
```bash
npm start
```

- Landing page and portal: http://localhost:3000
- Live demo: http://localhost:3000/app, then **Run full flow**

To run without touching Testnet, use simulation mode, which the page labels:
```bash
SIMULATE_CHAIN=1 npm start
```

## Environment Variables

Copy `.env.example` to `.env.local` (`provision` writes the wallets for you). Never commit real values. Without Velo keys, checkout is simulated and labelled.

<details>
<summary><b>All variables</b></summary>

| Name | What it is | Where to get it |
| :-- | :-- | :-- |
| `TREASURY_*`, `SHIPOWNER_*`, `LP_*`, `DEBTOR_*`, `AGENT_*`, `RELAYER_*` (`_PUBLIC`, `_SECRET`) | Testnet demo wallets | `npm run provision` |
| `VELO_API_KEY` | Velo Testnet API key (real checkout sessions) | [velo-build.dev](https://velo-build.dev) dashboard |
| `VELO_WEBHOOK_SECRET` | Verifies Velo webhooks | Velo dashboard |
| `VELO_CHECKOUT_ASSET` | Checkout asset, default `native` | Optional |
| `APP_URL` | Public site URL for checkout success and cancel links | Hosting provider |
| `LLM_API_KEY`, `LLM_MODEL`, `LLM_PROVIDER` | Gemini or Claude API key for the agent's PROCEED/HOLD judgment. A Claude key (`sk-ant-…`) uses Claude, any other key (Google's `AIza…` or `AQ.…`) Gemini; `LLM_PROVIDER=gemini\|anthropic` forces one. `LLM_MODEL` defaults to `gemini-3.5-flash` or `claude-opus-5-5`; when Gemini is rate-limited or overloaded the agent tries `LLM_FALLBACK_MODEL` (default `gemini-3.5-flash-lite`). Without a key the rules decide | [aistudio.google.com/apikey](https://aistudio.google.com/apikey) or [platform.claude.com](https://platform.claude.com) → API keys |
| `DATA_DIR` | Folder for accounts, sessions and portal invoices (`sailo.json`) | A persistent disk on the host |
| `SMTP_URL`, `MAIL_FROM` | Outgoing email for verification and password reset. Without them a deployed site skips email verification and can't send password-reset links. Test them first with `npm run check-mail` | Any SMTP provider (e.g. Resend, Gmail app password) |
| `NODE_ENV` | `production` hides development email links in the UI | Hosting provider |
| `TRUST_PROXY` | `1` trusts `X-Forwarded-For` (on by default in production) | Optional |
| `PORTAL_VOYAGE_MS` | Portal voyage length, default `60000` (the advance's Testnet transactions run during the voyage) | Optional |
| `KV_REST_API_URL`, `KV_REST_API_TOKEN` (or `UPSTASH_REDIS_REST_*`, or `REDIS_URL`) | Shared Redis store for accounts, portal invoices and the demo run. Required on Vercel | Upstash via the Vercel Marketplace |
| `WALLET_ENCRYPTION_KEY` | Encrypts the portal's custodial Testnet wallet keys. Defaults to a key derived from `TREASURY_SECRET`: keep that secret unchanged, or existing portal wallets can't be unlocked | Optional |
| `PORTAL_ONCHAIN` | `0` runs new portal invoices in memory (simulated) instead of on Stellar Testnet | Optional |
| `OPS_TOKEN` | Lets the operator switch the live site between Testnet and simulation (open `/app?ops=<token>` once). Unset on a deployed server: switching is off | Optional, recommended on deploy |
| `PORT` | Server port, default `3000` | Optional |
| `DEMO_TICK_MS` | AIS tick interval, default `1800` | Optional |
| `SIM_LATENCY_MS` | Fake network delay in simulation mode, default `450` | Optional |
| `NOIRXVELO_DATA_FILE` | File for the demo invoice store; empty keeps it in memory | Optional |
| `LIVE` | `1` runs the live Testnet tests in `npm test` | Optional, tests only |
| `SIMULATE_CHAIN` | `1` runs the contracts in memory, labelled "simulated". Turns on automatically when wallet keys are missing | Optional |

</details>

## Testing

```bash
npm test
```

- 141 tests pass. Three live Testnet tests are skipped unless `LIVE=1` is set.
- `npm run lifecycle` runs the full Noir lifecycle on Testnet and prints Stellar Expert links.
- `npm run default-demo` runs default and recovery on Testnet.
- `npm run check-mail -- you@example.com` sends a test email with your SMTP settings.

## Deploy

Vercel (`vercel.json` is included) with a Redis store: add **Upstash** from the Vercel Marketplace (Storage tab), which sets `KV_REST_API_URL` and `KV_REST_API_TOKEN`. Accounts, portal invoices and the demo run are then shared by every instance and survive restarts. Render or Railway also work: start command `npm start`, Node 24, and point `DATA_DIR` at a persistent disk (or add the same Redis variables). Then set the Velo webhook URL to `https://<your-host>/api/webhooks/velo`. Health check: `GET /api/health`. See [`apps/server/README.md`](apps/server/README.md).

## Screens

| Ready | Overspend blocked | Settled |
| --- | --- | --- |
| ![Ready to run](docs/screenshots/demo-ready.png) | ![Overspend blocked](docs/screenshots/demo-overspend-blocked.png) | ![Settled](docs/screenshots/demo-settled.png) |

The first two were taken in simulation mode, the third on Stellar Testnet. Landing page: [docs/screenshots/landing.jpg](docs/screenshots/landing.jpg).

## Docs

- [PRD.md](PRD.md): product requirements
- [docs/testnet-proof.md](docs/testnet-proof.md): Testnet transactions and balances
- [docs/spikes.md](docs/spikes.md): live checks of the Noir contracts
- [docs/worklog.md](docs/worklog.md): build log
- [apps/server/README.md](apps/server/README.md): server and hosting notes

## What's Next

- **Per-invoice agent keys** (or a payee allow-list in the policy), so one leaked key can't touch other invoices.
- **Live AIS** feeds plus terminal discharge data, so delivery doesn't rest on AIS alone (it can be spoofed).
- **PHP stablecoin** settlement and an off-ramp, in place of testnet XLM at a demo rate.
- **Investor pool contract** so many LPs can fund many invoices.
- **SEC pathway:** financing company licence or regulatory sandbox.

## Credits

Built on [Noir](https://github.com/noirx402/noir) agent contracts, [Velo](https://velo-build.dev) checkout and the [Stellar](https://stellar.org/) Testnet. Icons on the demo page include free icons from [Jiggicons](https://jiggicons.com).

<details>
<summary><b>Libraries and references</b></summary>

**Libraries**

| Library | Used for |
| :-- | :-- |
| [`@noirx402/agent-sdk`](https://github.com/noirx402/noir) 0.3.0 | All Noir contract calls (register, policy, escrow, check, authorize, claim, unlink) |
| [`@carts1024/velo-sdk`](https://github.com/Velo-Ecosystem-Collection/Velo) 0.1.0-alpha.4 | Checkout sessions and signed webhook verification |
| [`@stellar/stellar-sdk`](https://github.com/stellar/js-stellar-sdk) 16.4.1 | Keypairs, native XLM asset contract, Testnet config |
| [Nodemailer](https://nodemailer.com/) | Verification and password-reset email |
| [`@vercel/functions`](https://vercel.com/docs/functions) | Vercel deployment of the API |
| [tsx](https://github.com/privatenumber/tsx), [esbuild](https://esbuild.github.io/), [TypeScript](https://www.typescriptlang.org/), [Vitest](https://vitest.dev/) | Running, bundling, typing and testing |
| [`@anthropic-ai/sdk`](https://github.com/anthropics/anthropic-sdk-typescript) 1.3.0 (optional) | Claude's PROCEED/HOLD decision on each permitted payout, when a Claude key is set (Gemini is called over REST, no package) |
| [Mermaid](https://mermaid.js.org/) | Diagrams in this README |

**Ideas and references:** the Velo × Noir Builder Handbook, the Noir [SDK examples](https://github.com/noirx402/noir) (`check-and-pay.ts`, webhook relay) and the Velo [Express / Next.js examples](https://github.com/Velo-Ecosystem-Collection/Velo). Invoice factoring and AIS-based proof of delivery are standard trade-finance ideas, applied here to inter-island shipping.

</details>

## Scope

One demo route, Stellar Testnet only, fictional companies. Not built: live AIS feeds, peso payouts, a pooled investor contract, and per-invoice agent keys. Factoring is regulated in the Philippines, and invoice-backed products for investors may count as securities.

© 2026 Sailo
