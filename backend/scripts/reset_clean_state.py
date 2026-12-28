"""Script to completely wipe all synthetic, demo, and historical patient/sample/audit data.

Resets HemaTrust to a 100% genuine clean state:
- 0 Patients
- 0 CBC Reports
- 0 Baselines
- 0 Verification Results
- 0 Audit Events
- 0 On-Chain records
"""

import asyncio
import sys
from pathlib import Path

# Add backend root to sys.path
backend_dir = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(backend_dir))

from sqlalchemy import text

from app.database import engine


async def reset_database():
    print("=" * 60)
    print("HemaTrust: Resetting to 100% Clean Real-Data State")
    print("=" * 60)

    async with engine.begin() as conn:
        # Delete from child tables to parent tables
        tables = [
            "blockchain_audit_events",
            "verification_results",
            "biological_baselines",
            "cbc_reports",
            "patients",
        ]

        for tbl in tables:
            try:
                result = await conn.execute(text(f"DELETE FROM {tbl};"))
                print(f"[OK] Cleared table: {tbl} (rows deleted: {result.rowcount})")
            except Exception as e:
                print(f"- Table {tbl} (error: {e})")

        # Reset SQLite sequence if sqlite
        try:
            await conn.execute(text("DELETE FROM sqlite_sequence;"))
            print("[OK] Reset SQLite sequence counters.")
        except Exception:
            pass

    # Verify counts
    async with engine.connect() as conn:
        print("\n--- Final Table Counts Verification ---")
        for tbl in tables:
            try:
                res = await conn.execute(text(f"SELECT COUNT(*) FROM {tbl};"))
                count = res.scalar()
                print(f"Table '{tbl}': {count} records")
            except Exception as e:
                print(f"Table '{tbl}': error checking count ({e})")

    print("\n[OK] Reset complete. Application is in a pristine, empty real-data state.")


if __name__ == "__main__":
    asyncio.run(reset_database())
