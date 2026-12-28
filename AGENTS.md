# AGENTS.md: map of this repository

For AI coding agents and new developers. Read this first. Every path starts at the project root.

## What this is

1. HemaTrust finds **Wrong Blood in Tube (WBIT)**: blood that does not belong to the patient on the label.
2. It compares a new blood count (7 values) with the **same patient's own earlier results**.
3. It answers `PROCEED`, `FLAG_FOR_REVIEW`, `HARD_LOCK`, or `BASELINE_ESTABLISHED` (first sample).
4. A person reviews every stopped sample. A fingerprint of every decision goes to a blockchain. No patient data goes there.
5. It is a research prototype, tested on **simulated patients** only.

## Folder map

| Folder | What it is | Start reading at |
|---|---|---|
| `backend/` | The API (Python, FastAPI, SQLAlchemy) | `backend/app/services/verification_service.py` |
| `ml/` | The decision engine and the accuracy study (Python) | `ml/engine/likelihood.py` |
| `blockchain/` | The audit contract (Solidity, Hardhat) | `blockchain/contracts/HemaTrustAudit.sol` |
| `frontend/` | The website (React 19, TypeScript, Vite) | `frontend/src/App.tsx` |
| `scripts/` | Helper scripts for demos and exports | `scripts/README.md` |
| `docs/` | All documentation | `docs/README.md` |

## To change X, edit Y

| To change | Edit |
|---|---|
| How the decision is worked out | `ml/engine/likelihood.py`, `ml/engine/decision.py`, **and** the copy `frontend/src/demo/engine.ts` |
| Decision limits | Do not edit by hand. Run the study, or use the Settings page (`ml/models/artifacts/thresholds.json`) |
| The explanation text | `ml/engine/explain.py`, and `frontend/src/demo/engine.ts` |
| The steps of one check | `backend/app/services/verification_service.py` |
| Which samples count as history | `get_trusted_reports` in `backend/app/services/baseline_service.py` |
| Old reports from another lab | `backend/app/services/outside_report_service.py`, `docs/13-old-reports.md`, and the copy in `frontend/src/demo/` |
| An API endpoint | `backend/app/api/<name>.py`, its schema in `backend/app/schemas/`, and `docs/05-api-reference.md` |
| Who may do what | `ROLE_PERMISSIONS` in `backend/app/api/auth.py`, `backend/app/api/router.py`, and `frontend/src/demo/server.ts` |
| A database table | `backend/app/models/`, a migration in `backend/alembic/versions/`, and `docs/04-data-model.md` |
| A setting | `backend/app/config.py`, `.env.example`, `docker-compose.yml` |
| What goes on chain | `backend/app/blockchain/canonical.py`, `backend/app/services/blockchain_service.py` |
| The contract | `blockchain/contracts/HemaTrustAudit.sol`, then deploy again |
| The landing page | `frontend/src/story/` |
| The user manual | `frontend/src/manual/`, and `docs/10-user-manual.md` |
| A working page | `frontend/src/views/`. Page names: `frontend/src/shell/routes.ts` |
| Calls from website to API | `frontend/src/services/api.ts`, and `frontend/src/demo/server.ts` |
| Colours and fonts | `frontend/src/styles/tokens.css` |
| 3D and motion | `frontend/src/effects/` |
| The example cases | `backend/app/services/demo_scenario_service.py`, and `frontend/src/demo/scenarios.ts` |
| The simulated patients | `ml/evaluation/cohort.py` |

## Commands

Run from the project root, with the Python environment active.

| Do | Command |
|---|---|
| Install Python packages | `pip install -r backend/requirements.txt` |
| Install Node packages | `cd blockchain && npm install`, then `cd frontend && npm install` |
| Start the chain | `cd blockchain && npm run node`, then in a second terminal `npm run deploy:local` |
| Start the API | `cd backend && python -m uvicorn app.main:app --port 8000 --reload` |
| Start the website | `cd frontend && npm run dev`, then open <http://localhost:3000> |
| Test the backend and engine | `cd backend && python -m pytest -q` |
| Test the contract | `cd blockchain && npx hardhat test` |
| Check Python style | `python -m ruff check --config ruff.toml backend ml scripts` |
| Check TypeScript | `cd frontend && npm run lint` |
| Build the website | `cd frontend && npm run build` |
| Build the demo (no server needed) | `cd frontend && npm run build:demo` (or `npm run dev:demo` to try it) |
| Run the accuracy study | `python -m ml.evaluation.run` (it overwrites the results, limits and model) |
| Update the demo after a new study | `python scripts/export_demo_model.py`, then `node frontend/src/demo/tests/run.mjs` |

First-time setup is in `docs/12-runbook.md`. For a quick start, set `DATABASE_URL=sqlite+aiosqlite:///./hematrust.db` in `backend/.env`.

## Data flow

1. A technician types the values in. The website calls `POST /api/v1/cbc-reports/ingest-and-verify`.
2. The API checks the login token and the role.
3. The report is saved in `cbc_reports`.
4. The API reads the patient's **earlier trusted** reports.
5. The engine works out the expected range and compares "same person" with "another patient".
6. The second-opinion model may turn a release into a review. It can never do the opposite.
7. If the sample is stopped, the API looks for a swap partner.
8. The decision and the explanation are saved in `verification_results`.
9. With fewer than 3 own tests, reports from other labs are looked at too. They can only turn a release into a review.
10. The fingerprint is saved in `blockchain_audit_events` and sent to the chain. If the chain is off, it waits.
11. The website shows the result. A pathologist decides on stopped samples.

## Rules

* **Honest numbers.** Accuracy figures come only from `ml/evaluation/results/metrics.json`. Always say "simulated patients". Never type a figure by hand.
* **Never claim** 100% accuracy, medical approval, or use in a real hospital.
* **No secrets** in code or docs. Never commit an `.env` file. `.env.example` shows the names.
* **No patient data on chain.** Only fingerprints and coded references.
* **The second opinion can only raise a case to review.** Never let it release one.
* **An old report from another lab can only raise a case to review.** It never clears a tube. See `docs/13-old-reports.md`.
* **Simple English** everywhere: short sentences, everyday words. Explain medical words. No emoji.
* **Status** is always colour, icon and word: Released, Needs review, Locked, First sample.
* **Motion** must stop under `prefers-reduced-motion`.
* When you change behaviour, change the matching page in `docs/` too.

## Common mistakes

* Changing the Python engine but not `frontend/src/demo/engine.ts`. Run the parity test.
* Comparing a sample with itself, or with later or locked samples.
* Running `python -m ml...` or `scripts/...` from inside a subfolder. Use the project root.
* Creating `.env` in the project root and expecting the API to read it. The API reads `backend/.env`.
* Forgetting to deploy the contract after the local chain restarts. The chain starts empty.
* Leaving out the last `/` in `/patients/` and `/cbc-reports/`.
* Thinking `PROCEED` means "surely the right patient". It means "fits the history".
* Letting a report from another lab clear a tube, or join the history. It may only raise a warning.
