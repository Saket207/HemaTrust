# 07 Security and privacy

HemaTrust is a prototype. This page says what is protected today and what is not.

## Login

* Passwords are stored as PBKDF2-SHA256 hashes with 310,000 rounds and a random salt. A hash cannot be turned back into the password.
* After login the server gives a signed token (HMAC-SHA256). It ends after 8 hours (`AUTH_TOKEN_HOURS`).
* Five wrong passwords (`MAX_FAILED_LOGINS`) lock the account for 15 minutes.
* There is no guest user. Every call except `/auth/login` and `/health` needs a token.
* The website keeps the token in `sessionStorage`, so it is gone when the browser tab closes.
* The server looks the user up on every call, so a disabled account stops working at once.

Code: `backend/app/security.py` and `backend/app/api/auth.py`.

## Roles

| Can they... | Lab technician | Pathologist | Lab director (Admin) |
|---|---|---|---|
| Add patients and samples | yes | yes | yes |
| See samples, cases, accuracy and the audit log | yes | yes | yes |
| Approve, reject, pass on or release a held sample | no | yes | yes |
| Add an old report, and confirm one that someone else added | yes | yes | yes |
| Check a record and send waiting records to the chain | no | yes | yes |
| See and change the decision limits | no | no | yes |
| Run example cases, clear made-up patients | no | no | yes |

The website hides buttons a role may not use, but the **server** makes the real check. The exact permission names are in [05](05-api-reference.md#permissions).

## Access log

The `access_log` table gets a row for: every login (good or bad), opening a patient, listing or searching patients, opening a case, every reviewer action, adding, viewing, confirming or rejecting an old report, and every change of the limits. A row holds who, what, which record, when, and the network address. It never holds medical values.

It does **not** cover the sample queue, single reports, baselines, or adding a patient or sample. There is no page to read the log; use the database.

## Pseudonyms

On the chain a sample is known only by a coded reference. It is an HMAC-SHA256 of the patient id and report id, made with `PSEUDONYM_SECRET`. Without the secret nobody can work back to the patient. Without a secret set (development only), a public salt is used, which is weaker.

Never change `PSEUDONYM_SECRET` after go-live, or old references can no longer be matched.

## Safe start

When `ENVIRONMENT` is not `development` or `testing`, the server refuses to start if:

* `AUTH_SECRET` is missing,
* `PSEUDONYM_SECRET` is missing, or
* the chain is on and the key is the public Hardhat test key.

Outside development, demo accounts are not created and the API page at `/docs` is off. The `/dev` calls and the change demo work only when `ENVIRONMENT=development`. The example cases (`/demo`) work only in development and testing.

Create the first account with `scripts/create_staff.py`, see [12](12-runbook.md#first-account-in-production).

## Other protection

* The server log holds ids only. It never holds a patient number, a blood value or a written reason.
* Only the websites in `CORS_ORIGINS` may call the API from a browser.
* Every answer has headers against framing, content guessing and caching.
* Database calls use SQLAlchemy with parameters, so typed text cannot become a database command.
* The chain gets a fingerprint only, see [06](06-blockchain-audit.md).

## Known gaps

Fix these before any real use.

| Gap | Effect |
|---|---|
| The record check is weaker when the chain is off | It then compares with our own database, and says so. See [06](06-blockchain-audit.md#how-to-check-a-record) |
| An old report from another lab can be a careful fake | It can cause a false alarm, but never clear a tube. See [13](13-old-reports.md) |
| No page to manage staff accounts | Use `scripts/create_staff.py`. Changing or blocking an account needs the database |
| No HTTPS in the included setup | Put a proxy with HTTPS in front |
| A reviewer's reason is saved as typed | Do not write names in it |
| The access log does not cover every read | See above |
| Tokens cannot be cancelled one by one | Signing out only removes the token from the browser. It stays valid until it ends |
| No limit on requests per address | Only the account lock slows down guessing |
| No second login step (MFA), no password change page | |
| Data in the database is not encrypted by HemaTrust | Use disk or database encryption |
| No outside security review | |

HemaTrust has not been checked against HIPAA, GDPR or any other law.

## Secrets

* Keep secrets in `.env` files or a secret manager. `.gitignore` leaves `.env` files out of the repository.
* The private key in `.env.example` and `backend/app/config.py` is the **public** Hardhat test key. Everyone knows it. Never send real money to it.
* Make a secret with `python -c "import secrets;print(secrets.token_hex(32))"`.
