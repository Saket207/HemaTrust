# 05 API reference

* Base address: `http://localhost:8000/api/v1`
* Format: JSON. Times are ISO 8601, for example `2026-08-01T09:30:00Z`.
* Login: send `Authorization: Bearer <access_token>` with every call except `/auth/login` and `/health`.
* In development, `http://localhost:8000/docs` shows a live page where you can try every call.

## Errors

Errors look like `{"detail": "text"}`. For 422, `detail` is a list that names each wrong field.

| Code | Meaning |
|---|---|
| 400 | The request makes no sense, for example an unknown patient id |
| 401 | Not logged in, or the session ended |
| 403 | Your role may not do this, or the call only works in development |
| 404 | Not found |
| 409 | Conflict: patient number already used, or the chain receipt does not match |
| 422 | A field is missing or wrong |
| 423 | Account locked for 15 minutes after too many wrong passwords |
| 500 | A fault in the server |

Every call that needs a login can answer 401, 403 and 422. The tables below list only the extra errors.

## Permissions

| Permission | Technician | Pathologist | Admin |
|---|---|---|---|
| `patients:read`, `patients:create` | yes | yes | yes |
| `reports:read`, `reports:create` | yes | yes | yes |
| `verification:view` | yes | yes | yes |
| `verification:review`, `verification:override` | no | yes | yes |
| `audit:read` | yes | yes | yes |
| `audit:reconcile`, `audit:anchor` | no | yes | yes |
| `config:read`, `config:write` | no | no | yes |
| `demo:run` | no | no | yes |

The list is `ROLE_PERMISSIONS` in `backend/app/api/auth.py`. The rule per group of calls is in `backend/app/api/router.py`.

## System and login

| Call | Needs | Answer |
|---|---|---|
| `GET /health` (no `/api/v1`) | nothing | `status`, `version`, `environment` |
| `POST /auth/login` | nothing | `access_token`, `token_type`, `user`. Errors: 401, 423 |
| `GET /auth/me` | login | The user: `id`, `name`, `email`, `role`, `wallet_address`, `permissions` |

Login body: `username`, `password`, and optional `wallet_address` (`0x` and 40 hex characters).

```bash
curl -X POST http://localhost:8000/api/v1/auth/login \
  -H "Content-Type: application/json" \
  -d '{"username":"admin","password":"hematrust-demo"}'
```

## Patients

| Call | Permission | Answer |
|---|---|---|
| `POST /patients/` | `patients:create` | 201 and the patient. Error: 409 number already used |
| `GET /patients/?page=1&page_size=20&search=` | `patients:read` | `items`, `total`, `page`, `page_size`. `page_size` up to 100. `search` looks in the patient number |
| `GET /patients/{patient_id}` | `patients:read` | The patient. Error: 404 |

Create body: `mrn` (optional, 1 to 50 characters; without it the next free number such as `HT-000001` is given, and it can never be changed), `date_of_birth`, `sex` (`MALE`, `FEMALE`, `UNKNOWN`), and optional `source` (`LOCAL`, `TRANSFER`,
`EXTERNAL`) and `is_demo`. Keep the `/` at the end of `/patients/`.

## Blood counts

| Call | Permission | Answer |
|---|---|---|
| `POST /cbc-reports/ingest-and-verify` | `reports:create` | Saves **and** checks. Gives `report` and `verification`. Error: 400 patient not found |
| `POST /cbc-reports/` | `reports:create` | 201 and the report, without a check. Error: 400 |
| `GET /cbc-reports/{report_id}` | `reports:read` | The report. Error: 404 |
| `GET /cbc-reports/patient/{patient_id}?page=1&page_size=50` | `reports:read` | `items` (newest first), `total`, `page`, `page_size`. Only `ACTIVE` reports |

Body for both POST calls:

| Field | Needed | Notes |
|---|---|---|
| `patient_id`, `collected_at` | yes | `collected_at` may not be in the future |
| `hemoglobin` (g/dL), `rbc` (10^6/uL), `mcv` (fL), `mch` (pg), `rdw` (%), `wbc` (10^3/uL), `platelets` (10^3/uL) | no | Leave out what was not measured. `mch` is worked out from hemoglobin and `rbc` if missing |
| `recent_transfusion`, `transfusion_date` | no | The date is needed when `recent_transfusion` is true |
| `pregnancy_status` | no | `PREGNANT`, `NOT_PREGNANT`, `NOT_APPLICABLE`, `UNKNOWN` |
| `clinical_flags` | no | List of `CHEMOTHERAPY`, `ACUTE_BLEEDING`, `SURGERY`, `IRON_THERAPY`, `B12_FOLATE_THERAPY`, `INFECTION_OR_SEPSIS`, `DIALYSIS_OR_IV_FLUIDS` |
| `analyzer_id`, `received_at`, `source`, `is_demo` | no | `received_at` may not be before `collected_at` |

```bash
curl -X POST http://localhost:8000/api/v1/cbc-reports/ingest-and-verify \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"patient_id":"<id>","collected_at":"2026-08-01T09:30:00Z",
       "hemoglobin":13.2,"rbc":4.49,"mcv":88.6,"rdw":13.2,"wbc":7.9,"platelets":238}'
```

`verification` holds `id`, `report_id`, `patient_id`, `baseline_id`, `output_type`, `routing_decision`, `consistency_score`, `rule_score`, `ml_score`,
`confidence_level`, `parameter_breakdown`, `explanation`, `confound_factors`, `is_reviewed`, `reviewer_notes`, `reviewed_at` and `created_at`.
The meanings are in [04 Data model](04-data-model.md#verification_results).

## Baselines (patient history)

| Call | Permission | Answer |
|---|---|---|
| `GET /baselines/patient/{patient_id}` | `reports:read` | The history summary. Error: 404 when there is no report yet |
| `POST /baselines/patient/{patient_id}/recompute` | `verification:review` | The summary, worked out again |

## Verification (cases)

| Call | Permission | Answer |
|---|---|---|
| `GET /verification/queue?unreviewed_only=false&data_source=ALL&limit=100` | `verification:view` | List of cases, most urgent first. `data_source`: `ALL`, `LIVE`, `DEMO` |
| `GET /verification/{verification_id}/case-detail` | `verification:view` | `verification`, `patient`, `current_report`, `baseline`, `historical_reports` (up to 10), `audit_event`, `ui_state_category`. Errors: 404, and see the note |
| `POST /verification/{verification_id}/action` | role Pathologist or Admin | Records a decision. Error: 404 |
| `POST /verification/{verification_id}/review` | `verification:review` | Saves a note and marks the case as reviewed. Body: `reviewer_notes` (2 to 1000 characters). Error: 404 |
| `POST /verification/verify/{report_id}` | `verification:view` | Checks a saved report, or checks it again. Error: 404 |
| `GET /verification/report/{report_id}` | `verification:view` | The decision for a report. Error: 404 |

Action body: `action`, `reason` (5 to 1000 characters), optional `actor_address`.

| `action` | New decision | Effect on the history |
|---|---|---|
| `APPROVE` | `PROCEED` | The sample joins the history |
| `OVERRIDE` | `PROCEED` | The sample joins the history |
| `REJECT` | `HARD_LOCK` | The report becomes `ENTERED_IN_ERROR` and leaves the history |
| `FLAG_FOR_REVIEW` | `FLAG_FOR_REVIEW` | Stays out until someone decides |

The answer holds `verification_id`, `status`, `action`, `new_decision`, `audit_event_id`, `tx_hash` and `block_number`. The last two are
empty when the chain did not answer.

> **Note:** if a case has more than one audit entry, `case-detail` returns the oldest one, which is the engine's own decision.

`case-detail` also says which history was used:

| Field | Values |
|---|---|
| `history_basis` | `NONE`, `IN_HOUSE`, `OUTSIDE_ONLY` (only reports from another lab), `MIXED` |
| `outside_reports_used` | How many reports from another lab were looked at |
| `outside_result` | `null`, `FITS`, `DOES_NOT_FIT` |

## Old reports from another lab

What they may and may not do is explained in [13](13-old-reports.md).

| Call | Permission | Answer |
|---|---|---|
| `POST /outside-reports/` | `reports:create` | 201 and the report. Errors: 404, 409 (copy), 422 (refused) |
| `GET /outside-reports/patient/{patient_id}` | `reports:read` | All old reports of the patient, newest first. Error: 404 |
| `POST /outside-reports/{report_id}/confirm` | `reports:create` | The report. Errors: 403 (you added it yourself), 404, 409 (already decided), 422 (no method) |

* Body to add: `patient_id`, `collected_at`, `outside_lab_name`, `outside_report_no`, optional `document_sha256`, and the blood values with the names of a CBC report.
* Body to confirm: `decision` (`CONFIRMED` or `REJECTED`) and `method` (`PHONE`, `WEBSITE_OR_QR` or `PAPER_ORIGINAL`, needed for `CONFIRMED`).
* A report has `id`, `patient_id`, `collected_at`, `outside_lab_name`, `outside_report_no`, `document_sha256`, `outside_status`, `added_by_name`,
  `confirmed_by_name`, `confirmed_at`, `confirm_method`, `flags` (list of warnings), `values` and `created_at`.

## Audit

| Call | Permission | Answer |
|---|---|---|
| `GET /audit/records?status_filter=&limit=50&offset=0` | `audit:read` | Audit entries, newest first. `limit` up to 100 |
| `GET /audit/{audit_id}` | `audit:read` | One entry. Error: 404 |
| `GET /audit/stats/health` | `audit:read` | Counts per state, `network`, `contract_address`, `is_connected` |
| `POST /audit/{audit_id}/reconcile` | `audit:reconcile` | Makes the fingerprint again and compares. `status` is `VERIFIED` or `TAMPER_DETECTED`. `checked_against` is `chain` or `database`, and `message` says why. `on_chain_hash` is the value it was compared with, also when that came from the database. Error: 404 |
| `POST /audit/retry-pending` | `audit:anchor` | Sends up to 50 waiting entries of any kind. Gives `tried`, `confirmed` |
| `POST /audit/{audit_id}/anchor` | `audit:anchor` | Accepts a transaction sent from a wallet, after checking its receipt. Errors: 404, 409 |
| `POST /audit/override` | `verification:override` | 201. Saves an override entry and sends it to the chain. It does **not** change the decision; use `/action` for that. Error: 404 |
| `POST /audit/{audit_id}/record-mismatch` | `audit:reconcile` | Logs a failed check as a new entry and sends it to the chain. Error: 404 |
| `POST /audit/{audit_id}/tamper-simulate` | `config:write` | **Development only.** Really changes the saved record, to show how a change is found. Errors: 403, 404 |

Bodies: `anchor` needs `tx_hash` and `block_number` (the server reads the real block number from the chain), with optional `actor_address`, `network` and
`contract_address`. `override` needs `verification_id` and `reason`. `record-mismatch` needs `audit_id`, `on_chain_hash` and `calculated_hash`, with optional `notes`.

## Accuracy and monitoring

| Call | Permission | Answer |
|---|---|---|
| `GET /ml/metrics` | `verification:view` | The content of `ml/evaluation/results/metrics.json`. Error: 404 if the study was never run |
| `GET /ml/live?include_demo=false` | `verification:view` | What happened in this lab: decisions, alarms and what reviewers said |
| `GET /ml/drift?recent_days=30` | `verification:view` | Per value: `STABLE`, `WARNING`, `DRIFT_DETECTED` or `NOT_ENOUGH_DATA` (fewer than 20 results) |
| `GET /ml/generated-at` | `verification:view` | When the metrics file was written |

## Settings

| Call | Permission | Answer |
|---|---|---|
| `GET /config/thresholds` | `config:read` | The decision limits |
| `PUT /config/thresholds` | role Admin | Saves new limits to `ml/models/artifacts/thresholds.json` and uses them at once |

| Field | Allowed | Meaning |
|---|---|---|
| `flag_log10_lr` | 0 to 20 | Review limit |
| `lock_log10_lr` | 0 to 40 | Lock limit. If it is below the review limit, it is raised to it |
| `second_opinion_flag` | 0 to 1 | Second-opinion limit |
| `prior_wbit` | above 0, below 0.1 | Share of samples that are swaps |
| `source` | text | Filled in by the server with who changed it and when |

## Demo and development

| Call | Permission | Answer |
|---|---|---|
| `GET /demo/scenarios` | `verification:view` | The five ready-made cases |
| `POST /demo/run/{scenario_id}` | `demo:run` | Runs case `a`, `b`, `c`, `d` or `e`. Errors: 400, 403, 500 |
| `POST /dev/seed` | `config:write` | Loads practice data from `ml/generated/`. Errors: 403, 404 |
| `POST /dev/clear-demo` | `config:write` | Deletes made-up patients. Error: 403 |
| `POST /dev/reset-all` | `config:write` | Deletes **all** patients, samples, decisions and audit entries. Error: 403 |

The three `/dev` calls answer 403 unless `ENVIRONMENT=development`. The `/demo` calls answer 403 outside development and testing.
