# 12 Runbook

How to start, stop, reset and fix HemaTrust. Run commands from the project root unless the line says `cd`.

You need **Python 3.12 or newer**, **Node 20 or newer**, and a web browser.

## Install (one time)

Windows PowerShell:

```powershell
python -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r backend/requirements.txt
Copy-Item .env.example backend/.env
cd blockchain; npm install; cd ..
cd frontend; npm install; cd ..
```

macOS or Linux:

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r backend/requirements.txt
cp .env.example backend/.env
(cd blockchain && npm install)
(cd frontend && npm install)
```

Then open `backend/.env` and change this line, so no database server is needed:

```
DATABASE_URL=sqlite+aiosqlite:///./hematrust.db
```

## Start

Use one terminal per part, in this order.

| Terminal | Commands | Ready when |
|---|---|---|
| 1. Chain | `cd blockchain`, then `npm run node` | It lists test accounts |
| 2. Contract, once after each chain start | `cd blockchain`, then `npm run deploy:local` | It prints an address |
| 3. API | Activate the Python environment, `cd backend`, then `python -m uvicorn app.main:app --port 8000 --reload` | <http://localhost:8000/health> says `healthy` |
| 4. Website | `cd frontend`, then `npm run dev` | <http://localhost:3000> opens |

The chain is optional. Without it everything else works, and audit entries wait. To leave it out, set `BLOCKCHAIN_ENABLED=false` in `backend/.env`.

## Start with Docker

```bash
docker compose up -d --build
docker compose ps
```

Open <http://localhost:3000>. The first start takes some minutes. The API waits until the local chain is ready. Data is kept in a Docker volume. Settings can come from a `.env` file in the project root.

> The Docker setup was checked by reading only. Docker was not available on the computer where it was written.

### Postgres

SQLite is enough for a demo. For a real server use Postgres:

1. Set `DATABASE_URL=postgresql+asyncpg://<user>:<password>@<host>:5432/<database>`.
2. Make the tables: `cd backend`, then `alembic upgrade head`. Alembic reads `DATABASE_URL` from the environment, not from `backend/.env`.
3. Start the API.

Do this on an **empty** database. If the API was started first, it already made the tables, and `alembic` will say they exist.
With Docker: `docker compose --profile postgres up -d`, and set `DOCKER_DATABASE_URL` in the root `.env` file, as shown at the top of `docker-compose.yml`.

## First account in production

Demo accounts exist only in development and testing. Make the first real account yourself, after the tables exist:

```bash
python scripts/create_staff.py --username asha --name "Dr. Asha Rao" --role ADMIN
```

It asks for the password twice and does not show it. The password needs at least 12 characters. Roles: `LAB_TECHNICIAN`, `PATHOLOGIST`, `ADMIN`.
With Docker (not tested): `docker compose exec backend python /scripts/create_staff.py` with the same options.

## Which .env file is read

| File | Read by |
|---|---|
| `backend/.env` | The API, when you start it inside `backend/` |
| `.env` (project root) | Docker Compose, and Hardhat (`PRIVATE_KEY`, `POLYGON_AMOY_RPC` for a public test network) |
| `frontend/.env.demo` | The demo build only. It holds no secrets |

Restart the program after a change. Never put an `.env` file in Git.

## Stop

Press `Ctrl+C` in each terminal. With Docker: `docker compose down` (keeps data) or `docker compose down -v` (deletes data).

When the local chain stops, its entries are gone. Our database still says `CONFIRMED` for them.

## Show the demo

1. Sign in as `admin`.
2. Press **Example cases** and run A to E. Or run all five from a terminal while the API is on: `python scripts/demo_all_scenarios.py`.
3. Open the locked case (B) and explain the charts.
4. Open **Audit log** and check a record.
5. Open **Accuracy**, then **Limits**.

Without any server, use the demo build, see [08](08-frontend-guide.md#demo-mode).

## Reset

| Goal | How |
|---|---|
| Remove made-up patients | Samples page, as admin. Or `POST /api/v1/dev/clear-demo` |
| Delete all patients, samples, decisions and audit entries | `cd backend`, then `python scripts/reset_clean_state.py`. **Cannot be undone** |
| Start with an empty database | Stop the API, delete `backend/hematrust.db`, start again |
| Load 64 practice patients | `python -m ml.synthetic_data.cli generate`, then `POST /api/v1/dev/seed` as admin |
| Back to the measured limits | `python -m ml.evaluation.run`. It also trains the second opinion again |

## When something goes wrong

| What you see | Likely reason | What to do |
|---|---|---|
| Login says "Wrong username or password" | The password in `DEMO_PASSWORD` was used only when the account was first made | Use the first password, or start with an empty database |
| "Account locked for a few minutes" | Five wrong passwords | Wait 15 minutes |
| Login answers 500 | The database has no tables | Look for `db_init_warning` in the log. Check `DATABASE_URL`, then start the API again |
| You are signed out after each API restart | `AUTH_SECRET` is empty, so a new one is made at every start | Set `AUTH_SECRET` |
| Audit entries stay `RETRYING` or `PENDING` | The chain is not running | Start it, deploy, press **Send waiting records** |
| Audit entries are `FAILED`, "Receipt does not contain this record's id and hash" | The contract was not deployed after the chain started | Run `npm run deploy:local`. Failed entries are not sent again |
| "Connected to chain X, expected Y" | Wrong `BLOCKCHAIN_CHAIN_ID` | Use 31337 for the local chain |
| MetaMask shows a nonce error | The local chain was restarted | In MetaMask, clear the activity data of that account |
| `No module named 'ml'` | Command run in the wrong folder | Run `python -m ml...` from the project root |
| Port already in use | An old program still runs | Close it, or use another port |
| The website shows no data | The API is off or not on port 8000 | Check <http://localhost:8000/health> |
| Accuracy page says no evaluation found | `metrics.json` is missing | `python -m ml.evaluation.run` |

## Before going live

HemaTrust is a prototype and must not be used on real patients today. This is the list of what would be needed.

- [ ] Close the gaps in [07](07-security-and-privacy.md#known-gaps) and [11](11-limitations.md#open-software-gaps).
- [ ] `ENVIRONMENT=production`.
- [ ] New `AUTH_SECRET` and `PSEUDONYM_SECRET`, kept in a secret manager. Back up `PSEUDONYM_SECRET`.
- [ ] `CORS_ORIGINS` holds only your own website.
- [ ] A managed database with backups and encryption.
- [ ] HTTPS in front of the website and the API.
- [ ] A lasting chain, and a new key that holds only `SYSTEM_ROLE`. Keep the admin key offline.
- [ ] Remove `--reload` and the source folder mounts from the Docker setup.
- [ ] Limits chosen on your own lab data.
- [ ] A silent trial, staff training and regulator approval.
