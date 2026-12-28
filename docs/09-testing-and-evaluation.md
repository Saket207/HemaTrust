# 09 Testing and evaluation

## Run the tests

Run each line from the project root, with the Python environment active and the packages installed (see [12 Runbook](12-runbook.md)).

| What | Command |
|---|---|
| Backend and engine tests | `cd backend && python -m pytest -q` |
| Smart contract tests | `cd blockchain && npx hardhat test` |
| Website type check | `cd frontend && npm run lint` |
| Website type check and build | `cd frontend && npm run build` |
| Browser engine against the Python engine | `node frontend/src/demo/tests/run.mjs` |
| Python style check | `python -m ruff check --config ruff.toml backend ml scripts` |
| Accuracy study | `python -m ml.evaluation.run` |

The backend tests need no Postgres and no blockchain. They use a temporary SQLite database in memory.

`.github/workflows/ci.yml` runs the style check, the backend tests, the contract tests and the website build on GitHub.

### What the backend tests cover

| File in `backend/tests/` | Covers |
|---|---|
| `test_identity_engine.py` | The engine: same person, other person, missing values, limits |
| `test_verification_pipeline.py`, `test_demo_scenarios.py` | A whole check from sample to decision |
| `test_baseline_integrity.py`, `test_baseline_service.py`, `test_baseline_api.py` | Only trusted earlier samples form the history |
| `test_security.py`, `test_auth_and_queue.py` | Login, roles, locks |
| `test_canonical_hashing.py`, `test_blockchain_service.py`, `test_audit_api.py` | Fingerprints, privacy, receipts |
| `test_chain_and_production.py` | The chain check, sending reviewer actions, quiet logs, production rules, older databases |
| `test_outside_reports.py` | Old reports: a match never clears, a mismatch only raises to review, a second person confirms |
| `test_patient_api.py`, `test_report_api.py`, `test_live_entry_and_queue_filter.py` | Patients, reports, queue |
| `test_ml_evaluation_study.py` | The accuracy study: patients never mixed, limits keep to their budget, published numbers and model belong together |
| `test_delta_rules.py`, `test_feature_extractor.py`, `test_ml_evaluation.py`, `test_synthetic_data.py` | The older rule method, kept for comparison, and the practice data |

## The accuracy study

> All results come from **simulated patients**. They show that the method works as designed. They do not show how it works in a real hospital.

The numbers are in [ml/evaluation/results/REPORT.md](../ml/evaluation/results/REPORT.md). We do not copy them here, so they can never be out of date.

How it works:

1. **Make patients.** `ml/evaluation/cohort.py` makes thousands of simulated patients. It is messy on purpose: long-term illness, events nobody recorded, two machines, missing values, delayed tubes.
2. **Swap some tubes.** A swapped tube holds the blood of another random patient, about half the time of the same sex.
3. **Use three separate groups.** Train, validation and test patients are simulated on their own. No patient is in two groups.
4. **Train and choose.** `training.py` trains several models on the train group. The validation group decides which model and which limits to use.
   The rule: at most 1 in 100 genuine samples goes to review, and at most 1 in 1,000 is locked.
5. **Test once.** The test group is checked with everything fixed. HemaTrust is compared with older methods, such as the "delta check" many labs use.
6. **Make it harder.** The same model and limits are tried on new random patients and on simulated hospitals that are different: more noise, more unrecorded
   events, more children, more missing values, longer gaps. The report shows the worst case too.

The study takes about 5 to 10 minutes or more, depending on the computer. More detail is in [ml/README.md](../ml/README.md).

The study **overwrites** `metrics.json`, `REPORT.md`, `thresholds.json` and the second-opinion model. Limits changed on the Settings page are replaced too.
After a run, the browser demo needs the new files as well, see [08](08-frontend-guide.md#demo-mode).

## How to read metrics.json

| Key | Meaning |
|---|---|
| `generated_at`, `data` | When it was made, and that the data is simulated |
| `cohort` | How many patients, samples and swaps |
| `thresholds` | The limits that were chosen |
| `alarm_budget` | The largest share of genuine samples that may be stopped, used to choose the limits |
| `methods` | One entry per method, with the numbers below |
| `engine_alone_full_budget` | What the engine catches if it may use the whole budget without the second opinion |
| `model_comparison` | The models that were tried, and which one was chosen |
| `engine_by_group`, `combined_by_group` | Results split by type of sample |
| `calibration` | Whether a "30% chance" really means 30 out of 100 |
| `robustness` | Results on new random patients and on different simulated hospitals |

| Number in `methods` | Plain meaning |
|---|---|
| `sensitivity` | Of all swaps, the share that was caught |
| `false_alarm_rate` | Of all genuine samples, the share that was wrongly stopped |
| `specificity` | Of all genuine samples, the share that was released |
| `real_world_ppv` | Of all alarms, the share that would be real swaps, if swaps are as rare as in real life |
| `auroc` | How well the method puts swaps above genuine samples. 0.5 is guessing, 1.0 is perfect |
| `false_alarms_per_10000_samples` | The same as the false alarm rate, easier to picture |
| `sensitivity_95ci` | The range the true value is likely to be in |

`real_world_ppv` is low for every method, because real swaps are very rare. That is why each alarm goes to a person.
