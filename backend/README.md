# Backend

The HemaTrust API. It stores patients and samples, asks the engine in `ml/` for a decision, and sends audit fingerprints to the blockchain.
Built with Python 3.12+, FastAPI and SQLAlchemy.

## Layout

| Path | What is inside |
|---|---|
| `app/main.py` | Start of the app, safety checks, table creation |
| `app/config.py` | All settings (read from `.env`) |
| `app/security.py` | Password hashing and login tokens |
| `app/api/` | The endpoints, one file per group. `router.py` sets the permissions |
| `app/services/` | The work: checks, history, audit, example cases |
| `app/models/` | Database tables |
| `app/schemas/` | Shape of requests and answers |
| `app/blockchain/` | How the fingerprint is made, and the contract's function list |
| `alembic/` | Database migrations |
| `scripts/` | `reset_clean_state.py` deletes all data. `populate_demo_cases.py` adds five made-up patients |
| `tests/` | Tests |

## Commands

Run inside `backend/`, with the Python environment active.

```bash
pip install -r requirements.txt
python -m uvicorn app.main:app --port 8000 --reload
python -m pytest -q
```

Copy `../.env.example` to `.env` first, and set `DATABASE_URL=sqlite+aiosqlite:///./hematrust.db` for a quick start.
The live API page is at <http://localhost:8000/docs> (development only).

More: [API reference](../docs/05-api-reference.md), [data model](../docs/04-data-model.md), [runbook](../docs/12-runbook.md).
