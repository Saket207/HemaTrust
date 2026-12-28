# HemaTrust evaluation report

Generated 2026-12-28T14:34:32 UTC by `python -m ml.evaluation.run`.

**Data:** SIMULATED stress-test cohort (not real patients). 72000 simulated patients: 48000 to train, 12000 to choose the model and the limits, 12000 for the test. The test has 72213 samples checked against history, 2156 of them swaps. No patient and no donor is in two groups.

Swaps are over-represented in the test set so there are enough to count. Real-world numbers below assume wrong blood in tube in 0.05% of samples (about 1 in 2,000).

## Main result (test patients)

Ranges in brackets are 95 % intervals.

| Method | Swaps caught | Genuine samples wrongly flagged | AUROC | Real-world PPV | False alarms per 10,000 |
|---|---|---|---|---|---|
| Classic delta check (MCV > 3 fL or Hgb > 2 g/dL) | 79.1% (77.3%-80.9%) | 12.15% (11.87%-12.47%) | 0.9017 | 0.3% | 1214.8 |
| Previous HemaTrust rule matrix | 40.8% (38.6%-42.8%) | 0.46% (0.41%-0.52%) | 0.6982 | 4.2% | 46.2 |
| New likelihood engine (review or lock) | 52.5% (50.4%-54.7%) | 0.42% (0.37%-0.47%) | 0.9756 | 5.8% | 42.4 |
| New likelihood engine, hard-lock only | 34.3% (32.1%-36.3%) | 0.13% (0.10%-0.15%) | 0.9756 | 11.9% | 12.7 |
| Likelihood engine + ML second opinion | 89.7% (88.4%-90.9%) | 1.07% (1.00%-1.15%) | 0.9914 | 4.0% | 107.4 |

The review budget is 1% of genuine samples. In the running system the engine uses 43% of that budget and the second opinion the rest, so the engine row alone looks low. The engine's review limit may never be above 10,000 to 1, so strong evidence always reaches a person. If the engine could use the whole budget by itself, it would catch 64.5% with 0.99% wrongly flagged.

## Which model was chosen

Compared on the validation patients only, all with the same review budget.

| Model | Swaps caught (validation) | Genuine wrongly flagged | Chosen |
|---|---|---|---|
| Boosted trees, small (300 trees, 15 leaves) | 89.3% | 1.00% |  |
| Boosted trees, medium (600 trees, 15 leaves) | 89.2% | 1.00% |  |
| Boosted trees, large (400 trees, 31 leaves) | 90.0% | 1.00% | yes |
| Extra trees | 87.9% | 1.00% |  |
| Logistic regression | 76.3% | 1.00% |  |
| Average of the tree models | 89.6% | 1.00% |  |

## Running system by group (engine + second opinion, test patients)

| Group | Samples | Flagged | Rate (95 % range) |
|---|---|---|---|
| Genuine, event happened but was not recorded | 5255 | 230 | 4.4% (3.9%-5.0%) |
| Genuine, clinical event on record | 8378 | 216 | 2.6% (2.3%-2.9%) |
| Genuine, nothing special happened | 56424 | 307 | 0.5% (0.5%-0.6%) |
| Swap between a man and a woman | 1073 | 967 | 90.1% (88.2%-91.8%) |
| Swap between two patients of the same sex | 1083 | 966 | 89.2% (87.2%-90.9%) |

| Group | Swaps | Swaps caught (95 % range) | Genuine | Genuine wrongly flagged (95 % range) |
|---|---|---|---|---|
| 1 earlier sample | 356 | 82.6% (78.3%-86.2%) | 11964 | 1.40% (1.20%-1.62%) |
| 2 earlier samples | 341 | 88.3% (84.4%-91.3%) | 10852 | 1.23% (1.04%-1.45%) |
| 3 or more earlier samples | 1459 | 91.7% (90.2%-93.0%) | 47241 | 0.96% (0.87%-1.05%) |
| 3 to 5 earlier samples | 777 | 92.0% (89.9%-93.7%) | 25894 | 1.00% (0.89%-1.13%) |
| 6 or more earlier samples | 682 | 91.3% (89.0%-93.2%) | 21347 | 0.91% (0.79%-1.05%) |
| Children | 226 | 88.5% (83.7%-92.0%) | 7325 | 0.48% (0.34%-0.66%) |
| Adults | 1930 | 89.8% (88.4%-91.1%) | 62732 | 1.14% (1.06%-1.23%) |
| A clinical event is on record for the sample | 255 | 88.2% (83.7%-91.6%) | 8378 | 2.58% (2.26%-2.94%) |
| No clinical event on record | 1901 | 89.8% (88.4%-91.1%) | 61679 | 0.87% (0.80%-0.95%) |

## Engine alone by group (test patients)

| Group | Samples | Flagged | Rate (95 % range) |
|---|---|---|---|
| Genuine, event happened but was not recorded | 5255 | 64 | 1.2% (0.9%-1.6%) |
| Genuine, clinical event on record | 8378 | 155 | 1.8% (1.6%-2.2%) |
| Genuine, nothing special happened | 56424 | 78 | 0.1% (0.1%-0.2%) |
| Swap between a man and a woman | 1073 | 564 | 52.6% (49.6%-55.5%) |
| Swap between two patients of the same sex | 1083 | 569 | 52.5% (49.6%-55.5%) |

| Group | Swaps | Swaps caught (95 % range) | Genuine | Genuine wrongly flagged (95 % range) |
|---|---|---|---|---|
| 1 earlier sample | 356 | 41.6% (36.6%-46.8%) | 11964 | 0.42% (0.32%-0.55%) |
| 2 earlier samples | 341 | 54.2% (48.9%-59.5%) | 10852 | 0.47% (0.36%-0.62%) |
| 3 or more earlier samples | 1459 | 54.8% (52.3%-57.4%) | 47241 | 0.41% (0.36%-0.48%) |
| 3 to 5 earlier samples | 777 | 54.9% (51.4%-58.4%) | 25894 | 0.44% (0.36%-0.52%) |
| 6 or more earlier samples | 682 | 54.7% (50.9%-58.4%) | 21347 | 0.39% (0.31%-0.48%) |
| Children | 226 | 43.8% (37.5%-50.3%) | 7325 | 0.15% (0.08%-0.27%) |
| Adults | 1930 | 53.6% (51.3%-55.8%) | 62732 | 0.46% (0.41%-0.51%) |
| A clinical event is on record for the sample | 255 | 49.0% (42.9%-55.1%) | 8378 | 1.85% (1.58%-2.16%) |
| No clinical event on record | 1901 | 53.0% (50.8%-55.3%) | 61679 | 0.23% (0.20%-0.27%) |

## Robustness: same model, same limits, other patients

Same model and same limits as in the main test. Nothing was tuned again. Each check uses 6000 new simulated patients.

**Worst case, swaps caught:** 85.0% (Three times as many missing values).

**Worst case, false alarms:** 4.55% of genuine samples (Analyser and day-to-day noise 1.5 times larger). The target was 1%.

| Check | Swaps caught | Genuine wrongly flagged | Real-world PPV | Classic check: caught / wrongly flagged |
|---|---|---|---|---|
| New random seed 9107 | 88.2% (86.3%-90.0%) | 1.09% (0.99%-1.21%) | 3.9% | 79.0% / 12.39% |
| New random seed 9108 | 89.6% (87.8%-91.3%) | 1.04% (0.93%-1.14%) | 4.1% | 80.1% / 12.20% |
| New random seed 9109 | 86.9% (84.8%-88.9%) | 1.12% (1.01%-1.24%) | 3.7% | 75.0% / 11.91% |
| New random seed 9110 | 88.9% (86.9%-90.9%) | 1.17% (1.07%-1.29%) | 3.6% | 76.9% / 12.43% |
| New random seed 9111 | 87.4% (85.3%-89.4%) | 0.98% (0.88%-1.08%) | 4.3% | 76.7% / 12.10% |
| Analyser and day-to-day noise 1.5 times larger | 88.0% (86.1%-89.7%) | 4.55% (4.33%-4.76%) | 1.0% | 77.2% / 22.65% |
| Clinical events happen twice as often and are left out of the record twice as often | 89.0% (87.2%-90.8%) | 2.07% (1.93%-2.22%) | 2.1% | 78.7% / 17.89% |
| 30 % children, 35 % male, chronic conditions twice as common | 90.1% (88.4%-92.0%) | 0.86% (0.77%-0.97%) | 5.0% | 80.4% / 11.76% |
| Three times as many missing values | 85.0% (82.8%-87.3%) | 1.14% (1.03%-1.25%) | 3.6% | 68.0% / 9.99% |
| Four times as long between samples | 90.0% (88.0%-91.9%) | 1.25% (1.13%-1.37%) | 3.5% | 78.0% / 13.13% |
| Every swap is between two patients of the same sex | 88.6% (86.6%-90.4%) | 1.00% (0.90%-1.11%) | 4.2% | 74.5% / 11.99% |
| The donor of a swapped tube never has a clinical event (the setting used before) | 88.5% (86.6%-90.3%) | 1.05% (0.94%-1.16%) | 4.0% | 77.5% / 12.11% |
| Noise 1.25x, events 1.5x and less often recorded, missing values 2x, gaps 2x, 20 % children, chronic conditions 1.5x | 88.7% (86.9%-90.6%) | 2.81% (2.64%-3.00%) | 1.6% | 73.7% / 17.80% |

## Calibration: can the percentages be believed?

### Second opinion

The model's score is a chance for a group of samples where 3% are swaps, as in the simulation. In real life swaps are far rarer, so the real chance is much lower than the score.

Brier score 0.006169 (lower is better; always saying the average gives 0.028965).

| Predicted chance | Samples | Average predicted | Really swapped |
|---|---|---|---|
| 0% to 0.1% | 51888 | 0.0% | 0.0% |
| 0.1% to 1% | 13122 | 0.3% | 0.3% |
| 1% to 5% | 3406 | 2.2% | 1.9% |
| 5% to 10% | 723 | 7.1% | 6.2% |
| 10% to 25% | 635 | 15.8% | 12.3% |
| 25% to 50% | 421 | 35.4% | 29.2% |
| 50% to 75% | 261 | 63.0% | 46.7% |
| 75% to 90% | 225 | 83.2% | 74.7% |
| 90% to 99% | 537 | 96.3% | 95.7% |
| 99% to 100% | 995 | 99.8% | 99.9% |

### Identity engine

The engine's chance of wrong blood in tube. Samples are weighted so that swaps are as rare as in real life (0.05%).

Brier score 0.005496 (lower is better; always saying the average gives 0.000500).

| Predicted chance | Samples | Average predicted | Really swapped |
|---|---|---|---|
| 0% to 0.01% | 61703 | 0.001% | 0.002% |
| 0.01% to 0.1% | 4746 | 0.035% | 0.046% |
| 0.1% to 1% | 2357 | 0.335% | 0.184% |
| 1% to 10% | 1138 | 3.374% | 0.465% |
| 10% to 50% | 580 | 25.138% | 0.732% |
| 50% to 90% | 326 | 70.251% | 1.658% |
| 90% to 99% | 263 | 95.475% | 2.144% |
| 99% to 100% | 1100 | 99.865% | 8.895% |

Read the engine's chance as a ranking, not as a true percentage. In its highest group it says 99.9% on average, but at real-life rarity only 8.9% of those samples are swaps. The app shows this uncorrected chance today.

### Identity engine with a corrected chance (study only)

The same evidence, turned into a chance with one extra step that was fitted on the validation patients: 1 / (1 + exp(-(-7.2467 + 0.5296 x log10 ratio))). This is only part of the study. The app does not show it.

Brier score 0.000469 (lower is better; always saying the average gives 0.000500).

| Predicted chance | Samples | Average predicted | Really swapped |
|---|---|---|---|
| 0% to 0.01% | 22935 | 0.006% | 0.000% |
| 0.01% to 0.1% | 44512 | 0.027% | 0.011% |
| 0.1% to 1% | 3596 | 0.214% | 0.520% |
| 1% to 10% | 626 | 2.804% | 4.746% |
| 10% to 50% | 239 | 25.406% | 15.840% |
| 50% to 90% | 305 | 64.566% | 44.753% |

## What these numbers mean

* No method reaches 100 %. When two people have very similar blood, a blood count alone cannot tell them apart.
* PPV is the share of alarms that are real swaps once real-world rarity is applied. A low PPV is normal for rare errors and is why every alarm goes to a human reviewer.
* A patient's very first sample cannot be checked against history. HemaTrust marks it BASELINE_ESTABLISHING and, before transfusion, asks for a second independent sample (the two-sample rule).
* These results come from simulated data. They show the method works as designed; they do not replace a study on real hospital data. The robustness worlds are simulated too, by the same generator.
