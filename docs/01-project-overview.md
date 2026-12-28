# 01 Project overview

## The problem in one paragraph

A blood tube carries a label with a patient's name. Sometimes the blood inside belongs to someone else. This is
called **Wrong Blood in Tube (WBIT)**. It happens when the wrong patient is bled, or when two tubes are labelled
together and get mixed up. The lab machine measures the blood correctly, so the numbers look normal. They just belong
to another person. A published study (CAP Q-Probes, Dzik et al., 2009) found it in about 1 in 2,000 to 2,500 samples.
The result can be a wrong diagnosis, or blood of the wrong group given to a patient.

## The idea in one paragraph

Your blood count is a little like a signature. Some values, mainly the size of your red cells, change very slowly.
HemaTrust compares every new blood count with the **same patient's own earlier results** and asks one question:
*do these values come from this patient, or from someone else?*

## The story in one page

1. **A busy ward.** A nurse draws blood from two patients. Two tubes, two labels, one interruption. The labels are swapped.
2. **The lab.** The machine works perfectly. Both results look like normal results. No alarm rings.
3. **The danger.** The doctor reads another person's blood values under the patient's name.
4. **HemaTrust steps in.** It already knows the patient's earlier results. It works out the range it expects today.
5. **The check.** It compares two explanations: "same person" and "a different person". It says how strongly the values
   point to one or the other.
6. **The decision.** If the values fit, the result is released. If they do not, it is held for review or locked.
7. **The person.** A pathologist reads a plain explanation and decides. HemaTrust never has the last word.
8. **The proof.** A fingerprint of the decision is written to a blockchain log. If someone changes the record later, the
   fingerprint no longer matches.

## Who uses it

| Person | What they do |
|---|---|
| Lab technician | Adds patients and samples, sees the result at once |
| Pathologist (a doctor who runs the lab) | Checks held samples, then approves, rejects, passes on or releases them |
| Lab director (the admin role) | Everything above, and sets the decision limits |

## The four results

| Name on screen | Name in the code | Meaning |
|---|---|---|
| Released | `PROCEED` | The values fit the patient's own history |
| Needs review | `FLAG_FOR_REVIEW` | Something does not fit. A person must check |
| Locked | `HARD_LOCK` | The values look like another patient, or a value is impossible. Do not release |
| First sample | `BASELINE_ESTABLISHED` | There is no earlier result, so nothing can be compared yet |

## What HemaTrust does

* Checks a blood count (seven values) against the patient's earlier trusted results.
* Takes recorded events into account, such as a blood transfusion or pregnancy.
* Explains every decision in three parts: what we saw, what it means, what to do next.
* Looks for a possible swap partner among patients bled within 36 hours before or after.
* Writes an audit record with no patient data in it.

## What HemaTrust does not do

* It does not find a blood group and does not diagnose illness.
* It cannot check a patient's very first sample.
* It does not catch every swap. Two people can have almost the same blood values.
* It is not connected to a hospital system or a lab machine. Samples are typed in or sent to the API.
* It is a **research prototype**. No regulator has cleared it, and it has only been tested on simulated patients.

Next: [02 Architecture](02-architecture.md). Open points: [11 Limitations](11-limitations.md).
