# 03 How the engine works

The engine lives in `ml/engine/`. It is normal Python with no server and no database, so you can run it alone.

| File | Job |
|---|---|
| `likelihood.py` | Builds the two models and compares them. All medical constants are here |
| `decision.py` | Impossible-value limits, decision limits, final decision |
| `second_opinion.py` | Loads the trained model and gives a probability |
| `explain.py` | Writes the three-part explanation |

## The seven values

| Value | Plain meaning | How fast it can change |
|---|---|---|
| Hemoglobin (Hgb) | The protein that carries oxygen | Days (bleeding, transfusion, fluids) |
| RBC | Number of red cells | Days, together with hemoglobin |
| **MCV** | Average size of a red cell | Slowly. Red cells live about 120 days |
| **MCH** | Hemoglobin inside one red cell | Slowly |
| **RDW** | How different the red cells are in size | Slowly |
| WBC | Number of white cells | Hours (infection) |
| Platelets | Tiny cells that stop bleeding | Days |

A sudden jump in a slow value is the strongest hint of a different person. Missing values are fine: the engine uses the ones it has.

## Step 1: impossible values

`plausibility_problems` checks each value against very wide limits (`PLAUSIBLE_LIMITS`), for example hemoglobin from 1 to 25 g/dL.
A value outside them cannot come from a living person or a working machine. The sample is locked at once.

## Step 2: the same-person model

`build_person_model` uses the patient's **earlier trusted** samples and works out what to expect today.

* All values are put on a log scale, because blood values vary by a percentage and not by a fixed amount.
* Recent samples count more. A sample loses half its weight every 180 days.
* With few samples, the patient's own spread is not well known. So it is blended with **published normal variation**
  (`CV_I`, how much a healthy person varies, and `CV_A`, how exact the machine is). The published value counts as five extra samples.
* The expected range gets wider when the last sample is old, and wider again for children under 14, who are growing.

The range you see on screen is the expected value plus and minus two standard deviations.

The model also allows for days that are unusual but real. It mixes several explanations: normal change, wider change than usual, and
an illness nobody wrote down. Each **recorded** event (transfusion, pregnancy, chemotherapy, bleeding, surgery, iron or B12
treatment, infection, dialysis or drips) adds one more explanation. It widens only the values that event can change.

## Step 3: the other-patient model

This model describes the blood of a random hospital patient. It is a mix of 45% men, 45% women and 10% children, with typical hospital
averages and spreads (`_POPULATIONS`). It also knows which values move together, for example hemoglobin and red cell count.

## Step 4: the likelihood ratio

The engine asks both models how well they explain the seven values, then divides:

```
likelihood ratio (LR) = fit of "another patient" / fit of "this patient"
```

It is written as a power of ten, called `log10 LR`:

| log10 LR | Meaning |
|---|---|
| -3 | 1,000 times more likely to be this patient |
| 0 | Both explain the values equally well |
| +3 | 1,000 times more likely to be another patient |

Swaps are rare, so the engine also works out a **chance of wrong blood**. It starts from about 1 in 2,000 (`prior_wbit`) and
updates it with the LR. This chance is used for the "fit" score on screen: `score = 100 x (1 - chance)`. The decision itself uses the LR.

**Do not read this chance as an exact number.** In the study with simulated patients, high chances were much too high. Use it to see which sample is more
suspicious than another. The table is under "Calibration" in [REPORT.md](../ml/evaluation/results/REPORT.md).

## Step 5: limits

| Limit | Name | Effect |
|---|---|---|
| Lock | `lock_log10_lr` | At or above it: `HARD_LOCK` |
| Review | `flag_log10_lr` | At or above it: `FLAG_FOR_REVIEW` |
| Second opinion | `second_opinion_flag` | At or above it: a release becomes `FLAG_FOR_REVIEW` |

Nobody picked these by hand. `python -m ml.evaluation.run` chooses them on a separate group of simulated patients, so that only a small
share of genuine samples is stopped. It saves them in [thresholds.json](../ml/models/artifacts/thresholds.json). A lab director can change
them on the Settings page.

## Step 6: the second opinion

A machine-learning model (gradient boosting, which means many small decision trees added together) looks at the same evidence. It was trained on
**simulated** swaps. It can notice patterns that the LR misses. In the study it finds a large part of the swaps: the engine may use only a part of the
allowed false alarms, and the second opinion uses the rest. It has one rule: it can only send a sample **to** review. If the model file is missing, the engine works
without it.

## Step 7: swap partner

This step is in the API (`find_swap_candidate`), because it needs the database. When a sample is not released, it looks at up to 200 other samples
taken within 36 hours. If one patient's own history fits the sample at least 1,000 times better, the reviewer sees that sample's coded
reference. The other patient's name or number is never shown.

## Step 8: the explanation

| Part | Field | Question it answers |
|---|---|---|
| 1 | `observed_evidence` | What did we see? |
| 2 | `model_inference` | What does it mean? |
| 3 | `clinical_guidance` | What should I do now? |

The text is built from fixed sentences and the real numbers. No text-writing AI is used, so the same sample always gets the same words.

## Worked example

The patient is made up. The numbers below are the real output of the engine. Run it yourself from the project root:

```bash
python docs/examples/worked_example.py
```

The patient has four earlier samples, all with a red cell size (MCV) near 88. Two new tubes arrive with the same label.

<!-- example:start -->
```text
Review limit: 4.0   Lock limit: 6.83   (log10)
Second-opinion limit: 0.245796

Tube 1: the patient's own blood
  value       observed    expected range      z  log10 LR
  hemoglobin      13.2      12.7 to 14.2   -0.7     -0.68
  rbc             4.49        4.3 to 4.9  -0.49     -0.65
  mcv             88.6      86.2 to 90.1   0.52     -0.82
  mch             29.4      28.8 to 30.3  -0.28     -0.86
  rdw             13.2      12.4 to 13.8   0.27     -0.76
  wbc              7.9        5.2 to 8.2   1.69      0.04
  platelets        238    215.1 to 294.2  -0.71      -0.6
  all values together, log10 LR: -3.83
  chance of wrong blood:         0.0000%
  second opinion:                0.0059%
  decision:                      PROCEED

Tube 2: another person's blood
  value       observed    expected range      z  log10 LR
  hemoglobin      13.1      12.7 to 14.2  -0.98     -0.57
  rbc             4.15        4.3 to 4.9  -2.98      1.17
  mcv             95.5      86.2 to 90.1   7.35     10.65
  mch             31.6      28.8 to 30.3   5.36      5.21
  rdw             13.9      12.4 to 13.8   2.22      0.33
  wbc              6.9        5.2 to 8.2   0.49     -0.53
  platelets        214    215.1 to 294.2  -2.07      0.19
  all values together, log10 LR: 1.47
  chance of wrong blood:         1.4592%
  second opinion:                99.1257%
  decision:                      FLAG_FOR_REVIEW
```
<!-- example:end -->

**Tube 1** is the patient's own blood. The white cells are a little high, which is common, and everything else is in the middle of its range.
The LR is far below zero, so the result is released.

**Tube 2** is another person's blood. Look at the hemoglobin: it is well inside the expected range. A person who checks only hemoglobin would see nothing wrong.
But the red cells are much too large (MCV) and hold too much hemoglobin (MCH). The combined LR is above zero but below the review limit, because
the engine leaves room for unusual but real changes. The second opinion knows this pattern from the simulated swaps and sends the sample to review.
This is why HemaTrust uses both.

If the engine, the limits or the model change, run the script again. The output can change too.
