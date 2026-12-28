# HemaTrust: the detection part (ml/)

This folder answers one question for every new blood count (CBC):
**do these values come from the patient on the label, or from someone else?**

A CBC gives seven values: hemoglobin (Hgb), red cell count (RBC), red cell size (MCV), hemoglobin per
cell (MCH), red cell size spread (RDW), white cell count (WBC) and platelets (PLT).

All accuracy numbers come from **simulated patients**. They are in
[evaluation/results/REPORT.md](evaluation/results/REPORT.md). Read
[../docs/11-limitations.md](../docs/11-limitations.md) before you quote them.

## How one sample is checked

```
new blood count + the patient's EARLIER trusted samples + recorded events
        |
        v
engine/likelihood.py      builds the patient's own expected range for each value, then compares
        |                 "same person" with "another patient". Result: a likelihood ratio
        |                 (how many times better "another patient" explains the values)
        v
engine/second_opinion.py  a trained model reads the same evidence and gives a score from 0 to 1
        |
        v
engine/decision.py        impossible value, or ratio above the lock limit   -> HARD_LOCK
        |                 ratio above the review limit                      -> FLAG_FOR_REVIEW
        |                 score above the model limit                       -> FLAG_FOR_REVIEW
        |                 otherwise                                         -> PROCEED
        v
engine/explain.py         writes the three-part explanation in plain English
```

The second opinion can only send **more** samples to review. It can never release a sample that the
engine stopped. The backend calls these files from `backend/app/services/verification_service.py`.

## What each file does

| File | What it does |
|---|---|
| `engine/likelihood.py` | The identity engine: same person or another patient? |
| `engine/second_opinion.py` | Turns the evidence into 21 numbers (features) and runs the trained model |
| `engine/decision.py` | Turns evidence into release, review or lock |
| `engine/explain.py` | Plain-English text for the reviewer |
| `models/artifacts/second_opinion_hgb.joblib` | The trained second-opinion model (boosted decision trees) |
| `models/artifacts/thresholds.json` | The review, lock and model limits in use |
| `evaluation/cohort.py` | Makes the simulated patients. `World` holds the settings of the simulated hospital |
| `evaluation/scoring.py` | Checks every simulated sample against that patient's earlier samples |
| `evaluation/training.py` | Trains and compares models, chooses the limits |
| `evaluation/measures.py` | Rates, 95 % intervals, results by group, calibration |
| `evaluation/report.py` | Writes REPORT.md |
| `evaluation/run.py` | Runs all steps with one command |
| `evaluation/results/` | `metrics.json` (read by the website) and `REPORT.md` (for people) |
| `features/extractor.py`, `rules/delta_matrix.py` | The first version of HemaTrust (fixed rules). Only used as a comparison in the study |
| `models/anomaly_detector.py`, `models/evaluator.py` | An older Isolation Forest experiment. **The app does not use it.** Kept because a test still covers it |
| `synthetic_data/` | Makes the small practice data set for the demo database. Not used to train or measure the model |
| `generated/` | Output of `synthetic_data` |

## Train again and measure again

From the project root:

```bash
pip install -r ml/requirements.txt
python -m ml.evaluation.run
```

This takes roughly 5 to 10 minutes on a laptop. It rewrites `metrics.json`, `REPORT.md`,
`thresholds.json` and the model file, always together, so they fit each other. The random seeds are
fixed: with the same library versions you get the same numbers.

Then update the copy inside the browser demo and check that it gives the same answers:

```bash
python scripts/export_demo_model.py
node frontend/src/demo/tests/run.mjs
```

Note: if an admin changed the limits on the settings page, `thresholds.json` holds those values.
Running the study replaces them.

## How the study stays fair

1. **Three separate groups of patients**: train, validation, test. Each group is simulated on its own.
   No patient is in two groups, and the donor of a swapped tube always comes from the same group.
2. **Models learn on train only.** The kind of model, its size and all limits are chosen on validation only.
3. **The test patients never choose anything.** They are scored at the end, with everything frozen. (While this
   version was built, the test was scored twice. After the first time the engine got a bigger part of the alarm
   budget, because a unit test showed it released a plain swap in a transfused patient. The new limits were
   again chosen on validation.)
4. **Strong evidence always reaches a person.** The engine's own review limit may never be above 10,000 to 1.
5. **One alarm budget.** Engine and model together may flag 1 in 100 genuine validation samples. The model is
   judged by how many swaps it catches inside that budget.
6. **Only earlier samples count.** A sample is never compared with itself or with later samples, and a
   swapped sample never joins the history.
7. **Robustness.** The frozen model and limits are then tried on new random seeds and on simulated
   hospitals that differ from the training one (more noise, more unrecorded events, other patients, more
   missing values, longer gaps). REPORT.md shows the worst case first.

## Words used

* **Swap (WBIT, wrong blood in tube):** the blood is not from the patient on the label.
* **Swaps caught (sensitivity):** share of swapped samples that were stopped.
* **False alarm:** a genuine sample that was stopped.
* **AUROC:** how well a score ranks swaps above genuine samples. 0.5 is guessing, 1.0 is perfect.
* **PPV:** share of alarms that are real swaps. It is low because real swaps are very rare.
* **Calibration:** whether "30 % chance" really means 30 out of 100. The model's score is a chance for samples
  where 3 % are swaps, as in the simulation, not the real-life chance. The engine's percentage is too high for
  borderline and high cases (see REPORT.md), so use it to rank cases, not as an exact chance.

## If you change something

* The order of the 21 features is fixed in `FEATURE_NAMES`. The saved model and the browser demo depend on it.
  If you change it, train again and export again.
* The formulas in `engine/` also exist in TypeScript (`frontend/src/demo/engine.ts`). Change both.
* A model that is not a `HistGradientBoostingClassifier` cannot be exported to the browser demo.
* To use real hospital data, write a loader that returns the same `SimPatient` and `Visit` objects as
  `evaluation/cohort.py`. The rest of the study then works unchanged.
