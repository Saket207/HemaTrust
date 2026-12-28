# 02 Architecture

![Overall picture](architecture.svg)

HemaTrust has four parts, and each has its own folder.

| Part | Folder | Built with |
|---|---|---|
| Website | `frontend/` | React 19, TypeScript, Vite, Three.js for 3D |
| API | `backend/` | Python, FastAPI, SQLAlchemy |
| Decision engine | `ml/` | Python, NumPy, scikit-learn |
| Audit log | `blockchain/` | Solidity contract, Hardhat |

## System context

```mermaid
flowchart LR
  tech[Lab technician] -->|adds samples| hema[HemaTrust]
  path[Pathologist] -->|decides on held samples| hema
  admin[Lab director] -->|sets the limits| hema
  hema -->|fingerprint only| chain[(Blockchain log)]
  hema -.->|not built yet| lis[Hospital lab system]
```

Three kinds of staff use HemaTrust through a website. The only outside system it talks to is a blockchain node. It sends a
fingerprint there, never patient data. A link to a hospital lab system would be the next step, but it does not exist today.
Staff type the values in, or another program calls the API.

## Containers

```mermaid
flowchart TB
  subgraph browser[Browser]
    web[Website - React]
    wallet[MetaMask wallet - optional]
  end
  subgraph server[Server]
    api[API - FastAPI]
    engine[Decision engine - Python package]
    db[(Database - SQLite or Postgres)]
    files[(Model and limits files)]
  end
  node[Blockchain node]
  contract[HemaTrustAudit contract]
  web -->|JSON over HTTP| api
  api -->|function call| engine
  engine --> files
  api --> db
  api -->|signed transaction| node
  wallet -->|signed transaction| node
  node --> contract
```

The engine is not a separate service. The API imports it as a Python package, so a check is one function call. The API keeps
all data in one database and signs audit entries with its own key. A person can also send a waiting entry with their own
MetaMask wallet. The API then checks the transaction receipt before it accepts it. The trained model and the decision
limits are two files in `ml/models/artifacts/`. Postgres has open bugs today, see [11 Limitations](11-limitations.md#open-software-gaps).

## The path of one sample

```mermaid
sequenceDiagram
  participant T as Technician
  participant W as Website
  participant A as API
  participant E as Engine
  participant D as Database
  participant B as Blockchain
  T->>W: Enter the seven values
  W->>A: POST cbc-reports/ingest-and-verify
  A->>D: Save the report
  A->>D: Read earlier trusted reports
  A->>E: Compare same person and other patient
  E-->>A: Evidence, decision and reasons
  opt Decision is not PROCEED
    A->>D: Look for a swap partner within 36 hours
  end
  A->>D: Save the decision, refresh the history
  A->>B: Send the fingerprint
  B-->>A: Receipt, or no answer
  A->>D: Save the audit status
  A-->>W: Decision and explanation
  W-->>T: Released, Needs review, Locked or First sample
```

The main code is `verify_report` in `backend/app/services/verification_service.py`. Only samples taken **earlier** than this one
are used, and never the sample itself. Reports that are locked or waiting for review are left out, so a wrong tube cannot spoil
the history. If the chain does not answer, the decision still stands and the audit entry waits for a retry. The API does wait
a few seconds for the chain before it replies.

## Decision flow

```mermaid
flowchart TD
  start([New blood count]) --> plaus{Any impossible value?}
  plaus -->|yes| lock[HARD_LOCK]
  plaus -->|no| hist{Any earlier trusted sample?}
  hist -->|no| first[BASELINE_ESTABLISHED]
  hist -->|yes| lr[Work out the likelihood ratio]
  lr --> l1{At or above the lock limit?}
  l1 -->|yes| lock
  l1 -->|no| l2{At or above the review limit?}
  l2 -->|yes| flag[FLAG_FOR_REVIEW]
  l2 -->|no| so{Second opinion at or above its limit?}
  so -->|yes| flag
  so -->|no| go[PROCEED]
```

The checks run in this order, and the first one that fires decides. The second opinion comes last and can only turn a release
into a review. It can never release a sample the engine stopped. The three limits are in
`ml/models/artifacts/thresholds.json`, and a lab director can change them on the Settings page. The code is `decide` in
`ml/engine/decision.py`. The steps are explained in [03 How the engine works](03-how-the-engine-works.md).

## Audit anchoring

```mermaid
sequenceDiagram
  participant A as API
  participant D as Database
  participant N as Blockchain node
  participant C as Audit contract
  A->>A: Build a record with no patient data
  A->>A: Make its SHA-256 fingerprint
  A->>D: Save as PENDING
  A->>N: Send signed recordVerification
  N->>C: Run the contract
  C-->>N: Emit VerificationRecorded
  A->>N: Ask for the receipt
  alt Receipt holds the same id and fingerprint
    A->>D: Mark CONFIRMED with the block number
  else Node not reachable
    A->>D: Mark RETRYING, then FAILED after 3 tries
  else Receipt does not match
    A->>D: Mark FAILED
  end
```

A record becomes CONFIRMED only when the receipt on the chain holds this record's id and fingerprint. The API never makes up a
transaction id. Waiting entries can be sent again with the **Send waiting records** button. Reviewer decisions and
old reports from other labs are sent in the same way. More in [06 Blockchain audit](06-blockchain-audit.md).

## Deployment

```mermaid
flowchart LR
  user[Browser] -->|port 3000| nginx[frontend - nginx]
  nginx -->|forwards /api| back[backend - uvicorn, port 8000]
  back --> vol[(appdata volume - SQLite file)]
  back -->|port 8545| hh[hardhat-node - local chain]
  back -.->|optional profile| pg[(postgres)]
  judge[Browser] -->|static files only| demo[Demo build]
```

`docker-compose.yml` starts three services: the website, the API and a local test chain. The local chain is empty at every
start, so the compose file deploys the contract again each time. Without Docker you start the same three parts in terminals,
see [12 Runbook](12-runbook.md). The demo build is separate. It is a set of static files with no server, and the engine runs
in the browser. It is made for showing the product, see [08 Frontend guide](08-frontend-guide.md#demo-mode).
