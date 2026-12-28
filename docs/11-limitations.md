# 11 Limitations

Read this before you trust any number HemaTrust shows. All figures are in [REPORT.md](../ml/evaluation/results/REPORT.md).

## Limits of the method

### 1. All accuracy numbers come from simulated patients

The simulation is messy on purpose: long-term illness, two machines, events nobody recorded, clumped platelets, late tubes, missing values. But the same team wrote the simulation and the engine. Real hospital data will be harder. **Do not quote these numbers as medical performance.**

### 2. No blood count method can catch every swap

* Two people can have nearly the same blood values. Then no blood count can tell their samples apart. HemaTrust misses some swaps.
* Swaps are very rare, so **most alarms are false**, even with a good method. See "Real-world PPV" in the report.
* Lower limits catch more swaps and give more false alarms. The limits are a choice.
* When machines or patients vary more than in the simulation, false alarms go up a lot. See "Robustness" in the report.

### 3. The first sample cannot be checked

There is nothing to compare it with. HemaTrust says so and advises a second, separate sample before a transfusion. With only one earlier sample the check is weaker. A report from another lab can raise a warning, but it can never clear the tube, because it may be a fake. See [13](13-old-reports.md).

### 4. Missing notes cause false alarms

Transfusion, bleeding, chemotherapy, surgery, iron or B12 treatment, infection and drips change blood values. If nobody records them, a genuine sample may be stopped. After a very large event, such as a massive transfusion or a bone marrow transplant, the old history may be useless. A person must judge these cases.

### 5. The medical constants are general

* Published normal variation comes mostly from healthy European adults. It may not fit children, very sick people or other populations.
* The "other patient" model uses typical hospital averages. Every hospital is different.
* A machine that slowly drifts can look like a swap. The lab must still do its normal quality control.

### 6. The second opinion learned from simulated swaps

It can only ask for a review, never release a stopped sample. But what it knows comes from the simulation, and in the study it finds a large part of the swaps. It must be trained again on real, confirmed cases.

The "chance of wrong blood" of the engine is also not exact. High values are much too high. Use it to compare samples, not as a true percentage.

### 7. The blockchain proves less than people think

It shows that a record has not changed since it was written. It does not show that the record was right. The local chain is lost when it stops.

## Open software gaps

Checked on 28 December 2026 by running the code.

| Gap | What happens | Where |
|---|---|---|
| Decisions made before an old report was added are not checked again by themselves | Check the sample again, see [13](13-old-reports.md#the-honest-limit) | `backend/app/services/verification_service.py` |
| The Docker setup was never started | It was checked by reading only | `docker-compose.yml` |
| The public test network (Amoy) was never used | Only the local chain was tested | `blockchain/` |

Postgres was tested on 28 December 2026 with version 18: the migrations up and down, and the main steps of the API. The automatic tests still use SQLite. More security gaps are in [07](07-security-and-privacy.md#known-gaps).

## What would make it ready for real use

1. A study on real, anonymous blood count history with confirmed swaps, for example from MIMIC-IV (a research database on PhysioNet).
2. New limits chosen on that data, with false alarms checked by ward, age and sex.
3. A silent trial: HemaTrust runs beside the lab without changing anything, and every alarm is checked.
4. A security review.
5. Approval by the medical device regulator before any use on patients.
