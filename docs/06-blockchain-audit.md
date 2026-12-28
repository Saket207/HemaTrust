# 06 Blockchain audit

## Why

A database can be edited. If someone changes an old decision, nobody may notice. HemaTrust makes a **fingerprint** (a SHA-256 hash) of each
decision and writes it to a blockchain, a log that cannot be edited afterwards. If the saved decision changes later, its fingerprint no longer matches.

The chain shows that a record **has not changed**. It does not show that the record was **right**.

## What is written on chain

| Field | Example | Notes |
|---|---|---|
| `eventId` | `0xfa94...` | SHA-256 of the case id |
| `sampleRef` | `0x6107...` | Coded reference, made with a secret key (HMAC) |
| `reportHash` | `0x173f...` | The fingerprint |
| `eventType` | `AI_VERIFICATION_COMPLETED` | |
| `modelVersion` | engine and model name | |
| `score`, `hasScore` | 0 to 1000 | 1000 means 100.0%. First samples have no score |
| `pathway` | `ESTABLISHED_BASELINE_PROCEED` | See below |
| `actorRole`, `actor`, `timestamp` | | Role, account address and block time |
| `notes` | empty | The API always sends it empty. The wallet path sends `sha256:` and the hash of the note |

## What never goes on chain

Patient numbers, dates of birth, sex, blood values, events, explanations, and what a reviewer wrote. The internal ids of patients and reports are not sent either.

The contract also has functions that take plain text (`recordEmergencyOverride`, `recordReview`). HemaTrust does **not** call them. Do not put patient details in them: text on a chain can never be deleted.

## How the fingerprint is made

Code: `backend/app/blockchain/canonical.py`, and the browser copy in `frontend/src/utils/canonicalHash.ts`.

1. Build a small record: `actor_role`, `event_type`, `has_score`, `model_version`, `notes`, `parameter_summary`, `pathway`, `sample_ref`, `score`, `timestamp`.
   The summary holds only how far each value moved (difference, percent, z-score).
2. Write it as JSON with sorted keys and no spaces, so the same record always gives the same bytes.
3. Take the SHA-256 hash.

The full record stays in our database (`canonical_payload`).

## Pathways

| Pathway | When |
|---|---|
| `ESTABLISHED_BASELINE_PROCEED` | Released |
| `ESTABLISHED_BASELINE_REVIEW` | Sent to review |
| `ESTABLISHED_BASELINE_MISMATCH` | Locked |
| `FIRST_SAMPLE_BASELINE_ESTABLISHING` | First sample |
| `CONFOUND_FLAGGED` | Transfusion, pregnancy or a child under 14, whatever the decision was |
| `STALE_BASELINE_REDUCED_CONFIDENCE` | The history is older than 730 days |
| `EMERGENCY_OVERRIDE` | Any reviewer action |
| `OUTSIDE_REPORT_ADDED`, `OUTSIDE_REPORT_CONFIRMED`, `OUTSIDE_REPORT_REJECTED` | A report from another lab, see [13](13-old-reports.md) |

## States of an entry

| State | Meaning |
|---|---|
| `PENDING` | Saved, not sent yet |
| `SUBMITTED` | Sent, waiting for the block |
| `CONFIRMED` | The receipt was found on chain and matches this entry |
| `RETRYING` | The node did not answer. It can be sent again |
| `FAILED` | Three tries failed, or the receipt did not match |

The API sends every entry by itself, signed with `BLOCKCHAIN_PRIVATE_KEY`: check results, reviewer actions, old reports and failed record checks. If the chain
does not answer, the staff member's work is saved anyway and the entry waits. **Send waiting records** sends it later. A waiting entry can also be sent with a MetaMask wallet.

## The contract

`blockchain/contracts/HemaTrustAudit.sol`, Solidity 0.8.24, built on OpenZeppelin (well-known, reviewed building blocks).

| Function | Who may call it | What it does |
|---|---|---|
| `recordVerification` | `SYSTEM_ROLE`, `LAB_TECHNICIAN_ROLE` | Writes one entry. This is the only write function HemaTrust uses |
| `recordEmergencyOverride` | `PATHOLOGIST_ROLE`, admin | Writes an override with a text reason. Not used |
| `recordReview` | `PATHOLOGIST_ROLE`, `LAB_TECHNICIAN_ROLE`, admin | Writes a review with a text note. Not used |
| `getVerification(eventId)` | anyone | Reads one entry |
| `verifyReportHash(eventId, hash)` | anyone | Answers whether the stored fingerprint is the same |
| `totalEvents()`, `eventIdAtIndex(i)` | anyone | Lists entries |
| `pause()`, `unpause()` | admin | Stops and restarts writing |
| `grantRole`, `revokeRole` | admin | Gives or removes roles |

An `eventId` can be used only once, so an entry can never be overwritten. The account that deploys the contract gets every role. `AUDITOR_ROLE` exists but no function needs it.

## How to check a record

**In the app.** Open **Audit log**, choose a record, press **Check this record** (Pathologist or Admin). The server makes the fingerprint of the saved record again. Then it
reads the fingerprint stored in the contract and compares the two. The answer says what it was compared with:

| `checked_against` | Meaning |
|---|---|
| `chain` | The fingerprint was really read from the contract. This is the strong check |
| `database` | The contract could not be used, and the message says why. The record was compared with the copy in our own database. This is **weaker**: a person who can change the database could change both |

The second case happens when the entry is not confirmed yet, the chain is off, or the chain has no such record. A local test chain forgets everything when it stops.

What the check covers: the saved audit record, and for an old report also the report itself. It does not compare the case page or the blood values of our own samples with the audit record.

**By hand.** You can ask the contract without HemaTrust. The entry must be `CONFIRMED`, and the node must still be running. The contract address is in `blockchain/deployments/localhost.json`. You also need its `event_id_hex` and `report_hash_hex` from `GET /api/v1/audit/{audit_id}`.

```bash
cd blockchain
npx hardhat console --network localhost
```
```js
const c = await ethers.getContractAt("HemaTrustAudit", "0x5FbDB2315678afecb367f032d93F642f64180aa3")
await c.verifyReportHash("<event_id_hex>", "<report_hash_hex>")   // the first value must be true
```

For the strongest check, also make the fingerprint again from the saved record, with `compute_report_hash` in `canonical.py`, and use that value.

**See a change being caught.** With the project's Python environment active, run this from the project root. It uses a temporary database and a **made-up** transaction id. Nothing is sent to a chain.

```bash
python scripts/demo_tamper_detection.py
```

## Networks

| Network | Chain id | Use |
|---|---|---|
| Hardhat local | 31337 | Development. **Everything is lost when it stops** |
| Polygon Amoy | 80002 | Public test network. The contract has not been deployed there |

To deploy on Amoy, set `PRIVATE_KEY` (a funded **test** wallet) and, if you like, `POLYGON_AMOY_RPC` in the `.env` file in the project root, then run `npm run deploy:amoy` in `blockchain/`. After that:

* set `BLOCKCHAIN_RPC_URL`, `BLOCKCHAIN_CHAIN_ID=80002`, `BLOCKCHAIN_NETWORK_NAME=polygon_amoy`, `BLOCKCHAIN_CONTRACT_ADDRESS` and `BLOCKCHAIN_PRIVATE_KEY` for the backend;
* put the address in `frontend/src/abi/HemaTrustAudit.json` as `polygonAmoyAddress`. The deploy script does not update that file.
