# 04 Data model

The tables are defined in `backend/app/models/`. The API creates missing tables and adds missing columns when it starts. The same models work on SQLite and Postgres.

```mermaid
erDiagram
  patients ||--o{ cbc_reports : has
  patients ||--o| biological_baselines : has
  patients ||--o{ verification_results : has
  patients ||--o{ blockchain_audit_events : has
  cbc_reports ||--o| verification_results : "checked by"
  cbc_reports |o--o{ blockchain_audit_events : "logged in"
  biological_baselines |o--o{ verification_results : "used by"
  verification_results |o--o{ blockchain_audit_events : "logged in"
  staff_users ||..o{ access_log : "writes, no foreign key"
```

All ids are random UUIDs. "JSON" columns hold small structured data.

## patients

Who the patient is. Nothing medical.

| Column | Type | Notes |
|---|---|---|
| `id` | UUID | Primary key |
| `mrn` | text, 50 | Hospital patient number (Medical Record Number). Unique, given by the system, never changed. **Personal** |
| `date_of_birth` | date | **Personal** |
| `sex` | enum | `MALE`, `FEMALE`, `UNKNOWN`. **Personal** |
| `source` | enum | `LOCAL`, `TRANSFER`, `EXTERNAL` |
| `is_active` | boolean | False hides the patient from lists |
| `is_demo` | boolean | True for made-up patients |
| `created_at`, `updated_at` | time | |

There is no column for a patient's name.

## cbc_reports

One row per blood count.

| Column | Type | Notes |
|---|---|---|
| `id` | UUID | Primary key |
| `patient_id` | UUID | Points to `patients` |
| `hemoglobin`, `wbc`, `rbc`, `mcv`, `mch`, `rdw`, `platelets` | number | The seven values. Each may be empty. **Medical** |
| `analyzer_id` | text, 100 | Which machine |
| `collected_at` | time | When the blood was taken |
| `received_at` | time | When the lab got it, may be empty |
| `source` | enum | `ANALYZER`, `MANUAL_ENTRY`, `LIS_IMPORT`, `EXTERNAL_TRANSFER` |
| `status` | enum | `ACTIVE`, `ENTERED_IN_ERROR`, `SUPERSEDED`. Only `ACTIVE` rows can join the history |
| `recent_transfusion`, `transfusion_date` | boolean, date | **Medical** |
| `pregnancy_status` | enum | `PREGNANT`, `NOT_PREGNANT`, `NOT_APPLICABLE`, `UNKNOWN`. **Medical** |
| `clinical_flags` | JSON list | Other recorded events, for example `CHEMOTHERAPY`. **Medical** |
| `age_at_collection_days` | integer | Worked out from the date of birth |
| `is_demo` | boolean | |
| `origin` | text | `IN_HOUSE` (our own lab) or `OUTSIDE` (a report from another lab). Only `IN_HOUSE` rows can join the history |
| `outside_lab_name`, `outside_report_no` | text | Only for `OUTSIDE` rows, like all the rows below. See [13](13-old-reports.md) |
| `document_sha256` | text, 64 | Fingerprint of the file. The file is never stored |
| `outside_status` | text | `UNCONFIRMED`, `CONFIRMED`, `REJECTED` |
| `added_by`, `confirmed_by`, `confirmed_at` | UUID, UUID, time | Which staff members, and when |
| `confirm_method` | text | `PHONE`, `WEBSITE_OR_QR`, `PAPER_ORIGINAL` |
| `outside_flags` | JSON list | Warnings in plain English |
| `created_at` | time | |

## biological_baselines

A summary of each patient's trusted history, one row per patient. The website shows it. The engine itself reads the trusted reports again for each check.

| Column | Type | Notes |
|---|---|---|
| `id`, `patient_id` | UUID | One row per patient |
| `status` | enum | `NOT_ESTABLISHED` (0 samples), `PARTIAL` (1 or 2), `ESTABLISHED` (3 or more) |
| `confidence_level` | enum | `LOW`, `MEDIUM`, `HIGH`, or empty |
| `sample_count` | integer | |
| `parameter_stats` | JSON | Average, spread, lowest, highest, last value and trend per value. **Medical** |
| `window_config` | JSON | Which report ids were used |
| `oldest_report_date`, `newest_report_date` | time | |
| `is_stale` | boolean | True when the newest sample is older than 730 days |
| `last_updated`, `created_at` | time | |

The sample and day limits are settings, see `BASELINE_*` in `.env.example`.

## verification_results

The decision for one blood count.

| Column | Type | Notes |
|---|---|---|
| `id` | UUID | The website calls this the case id |
| `report_id` | UUID | Unique: one decision per report |
| `patient_id`, `baseline_id` | UUID | |
| `output_type` | enum | `BASELINE_ESTABLISHING` (no history), `PRELIMINARY_LOW_CONFIDENCE` (1 or 2 samples), `ESTABLISHED_BASELINE_VERIFICATION`, `CONFOUND_ADJUSTED_VERIFICATION` (a recorded event) |
| `routing_decision` | enum | `PROCEED`, `FLAG_FOR_REVIEW`, `HARD_LOCK`, `BASELINE_ESTABLISHED` |
| `consistency_score` | number | 0 to 100, empty for a first sample |
| `rule_score` | number | Today the same as `consistency_score`. The name is old |
| `ml_score` | number | 100 minus the second opinion in percent |
| `confidence_level` | enum | Copied from the baseline |
| `parameter_breakdown` | JSON | Per value: current, expected range, difference, z-score, log10 LR. **Medical** |
| `explanation` | JSON | The three-part text, the full evidence, and `review_outcome` after a review. **Medical** |
| `confound_factors` | JSON | Recorded events used in the check. **Medical** |
| `is_reviewed`, `reviewer_notes`, `reviewed_at` | boolean, text, time | Notes may hold **personal** details if staff write them |
| `created_at` | time | |

## blockchain_audit_events

Our own copy of each audit entry, with its state on the chain.

| Column | Type | Notes |
|---|---|---|
| `id` | UUID | |
| `verification_id`, `report_id`, `patient_id` | UUID | Links inside our database only. Never sent to the chain |
| `event_id_hex` | text, 66 | Id of the entry on the chain |
| `sample_ref_hex` | text, 66 | Coded sample reference |
| `report_hash_hex` | text, 66 | Fingerprint made when the record was saved |
| `event_type` | text | `AI_VERIFICATION_COMPLETED`, `EMERGENCY_OVERRIDE`, `RECONCILIATION_MISMATCH_DETECTED`, `OUTSIDE_REPORT_ADDED`, `OUTSIDE_REPORT_CONFIRMED`, `OUTSIDE_REPORT_REJECTED` |
| `pathway` | text | See [06](06-blockchain-audit.md#pathways) |
| `model_version`, `score`, `has_score` | text, number, boolean | |
| `canonical_payload` | JSON | The exact record the fingerprint was made from |
| `status` | text | `PENDING`, `SUBMITTED`, `CONFIRMED`, `RETRYING`, `FAILED` |
| `tx_hash`, `block_number`, `network`, `contract_address` | text, integer | Where it is on the chain |
| `actor_address`, `actor_role` | text | Which account and role |
| `retry_count`, `error_message`, `notes` | integer, text | `notes` holds the reviewer's reason |
| `created_at`, `submitted_at`, `confirmed_at` | time | |

## staff_users

| Column | Type | Notes |
|---|---|---|
| `id`, `created_at` | UUID, time | |
| `username` | text, 80 | Unique, small letters |
| `display_name`, `email` | text | **Personal** (staff) |
| `role` | enum | `LAB_TECHNICIAN`, `PATHOLOGIST`, `ADMIN` |
| `password_hash` | text | PBKDF2 hash, never the password |
| `wallet_address` | text, 42 | Optional |
| `is_active` | boolean | False blocks the account at once |
| `failed_logins`, `locked_until` | integer, time | For the 15-minute lock |

## access_log

| Column | Type | Notes |
|---|---|---|
| `id`, `created_at` | UUID, time | |
| `user_id`, `username`, `role` | | Who |
| `action` | text | For example `login`, `view_case`, `review_approve` |
| `target_type`, `target_id` | text | Which record |
| `ip_address` | text | |
| `success` | boolean | |

It never stores medical values.

## Where personal data is kept

| Data | Place | On the chain? |
|---|---|---|
| Patient number, date of birth, sex | `patients` | Never |
| Blood values and events | `cbc_reports`, `biological_baselines`, `verification_results` | Never |
| How far values moved (difference, percent, z-score) | `canonical_payload` in our database | Only inside the fingerprint |
| Reviewer's reason | `verification_results`, `blockchain_audit_events` | Never as text |

The server log holds ids only: no patient numbers, no blood values and no written reasons.

## Changing a table

1. Edit the model in `backend/app/models/`.
2. Add a migration in `backend/alembic/versions/`. Check it with `cd backend` and `alembic upgrade head --sql`.
3. Update the schema in `backend/app/schemas/`, the types in `frontend/src/types/index.ts`, and this page.
