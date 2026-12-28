"""Create a staff account. Use it for the first account in production.

    python scripts/create_staff.py --username asha --name "Dr. Asha Rao" --role ADMIN

The password is asked for on the screen, twice, and is not shown. It is never taken from the
command line, because commands are kept in the history of the computer.
"""

import argparse
import asyncio
import getpass
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BACKEND = ROOT / "backend" if (ROOT / "backend" / "app").is_dir() else Path("/app")  # Docker
MIN_LENGTH = 12


def read_password() -> str:
    password = getpass.getpass(f"Password (at least {MIN_LENGTH} characters): ")
    if len(password) < MIN_LENGTH:
        raise SystemExit(f"The password needs at least {MIN_LENGTH} characters. Nothing was saved.")
    if getpass.getpass("The same password again: ") != password:
        raise SystemExit("The two passwords are not the same. Nothing was saved.")
    return password


async def create(username: str, name: str, email: str, role: str, password: str) -> None:
    from sqlalchemy import select
    from sqlalchemy.exc import DBAPIError

    from app.database import async_session_factory, engine
    from app.models.user import StaffRole, StaffUser
    from app.security import hash_password

    try:
        async with async_session_factory() as db:
            taken = await db.scalar(select(StaffUser.id).where(StaffUser.username == username))
            if taken:
                raise SystemExit(f"The username '{username}' already exists. Nothing was saved.")
            db.add(
                StaffUser(
                    username=username,
                    display_name=name,
                    email=email,
                    role=StaffRole(role),
                    password_hash=hash_password(password),
                )
            )
            await db.commit()
    except (DBAPIError, OSError) as e:
        raise SystemExit(
            f"The database could not be used ({type(e).__name__}). Check DATABASE_URL, and make "
            "the tables first: start the API once, or run 'alembic upgrade head' in backend/."
        ) from None
    finally:
        await engine.dispose()
    print(f"Account '{username}' was created with the role {role}.")


def main() -> None:
    parser = argparse.ArgumentParser(description="Create a staff account.")
    parser.add_argument("--username", required=True)
    parser.add_argument("--name", required=True, help="Name shown on the screen")
    parser.add_argument("--email", default="")
    parser.add_argument("--role", required=True, choices=["LAB_TECHNICIAN", "PATHOLOGIST", "ADMIN"])
    args = parser.parse_args()
    username = args.username.strip().lower()  # the login page does the same
    if not username or not args.name.strip():
        parser.error("username and name must not be empty")

    os.chdir(BACKEND)  # so backend/.env and the database file are found, as for the API
    sys.path[:0] = [str(BACKEND), str(ROOT)]
    asyncio.run(create(username, args.name.strip(), args.email, args.role, read_password()))


if __name__ == "__main__":
    main()
