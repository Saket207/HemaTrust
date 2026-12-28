# Scripts

Helper scripts. Run them from the project root, with the Python environment active.

| Script | What it does | Needs |
|---|---|---|
| `python scripts/export_demo_model.py` | Copies the model, limits and accuracy numbers into the browser demo | A finished accuracy study |
| `python scripts/create_staff.py --username NAME --name "Full Name" --role ADMIN` | Creates a staff account, for example the first one in production. Asks for the password | A database with tables |
| `python scripts/demo_all_scenarios.py` | Runs the five example cases through the API. Reads `DEMO_USER` and `DEMO_PASSWORD` if set | The API on port 8000 |
| `python scripts/demo_tamper_detection.py` | Shows how a changed record is found. The transaction id in it is made up | Nothing. Uses a temporary database |
| `python scripts/demo_phase2_outputs.py` | Prints the full decision for five cases | Nothing. Uses a temporary database |
| `python scripts/demo_phase3_blockchain.py` | Prints the audit entry for four cases | A chain is optional. Uses a temporary database |
| `python scripts/seed_database.py` | Puts the practice patients into the database. They are **not** marked as made-up, so prefer `POST /api/v1/dev/seed` | Data from `python -m ml.synthetic_data.cli generate` |

More scripts for the database are in `backend/scripts/`. Setup is in the [runbook](../docs/12-runbook.md).
