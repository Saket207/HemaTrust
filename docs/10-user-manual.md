# 10 User manual

This is the text version of the **User manual** page on the website. Find your role and follow the steps.

> HemaTrust is a research prototype. Use it with made-up patients only.

## Before you start

1. Open the website. On your own computer that is <http://localhost:3000>.
2. The first page tells the story of the problem. Scroll to read it.
3. Open the working pages and sign in with your username and password. In the demo version, just choose a role.

| Demo user | Role | Can do |
|---|---|---|
| `tech` | Lab technician | Add patients and samples |
| `pathologist` | Pathologist | Also decide on stopped samples |
| `admin` | Lab director | Everything, also the settings |

The demo password is the `DEMO_PASSWORD` from your settings. If you did not set one, it is `hematrust-demo`.

## What the four results mean

| Result | Colour | Meaning | What to do |
|---|---|---|---|
| **Released** | teal | Fits the patient's own earlier results | Nothing |
| **Needs review** | yellow | Something does not fit | A pathologist must check |
| **Locked** | red | Looks like another patient, or a value is impossible | Do not release. Take a new sample |
| **First sample** | lavender | No earlier test in our own lab | Release with normal checks. Before a transfusion, take a second sample at another time |

## Lab technician

### Add a patient

1. Open **Samples** and press **Add a patient**.
2. You do not type a patient number. The app gives one when you save, for example HT-000001. It belongs to this patient only and never changes. If the patient already has a number on the wristband, tick the box and type it.
3. Choose the date of birth and the sex. Choose where the patient comes from.
4. Save. You can go on with **Check their first sample**.

### Add an old report from another lab

Use this when a patient is new here but brings a blood report from another lab.

1. Choose the patient and add the old report: date, name of the lab, report number and the blood values.
2. You may choose a photo or PDF. Only its fingerprint is saved. The file stays on your computer.
3. The report is saved as **not confirmed**. Read any warnings.
4. Ask **another** staff member to check it with the other lab and to confirm or reject it. You cannot confirm your own.

An old report can raise a warning, but it can never clear a tube. The first sample stays **First sample** even when it fits. More in [13](13-old-reports.md).

### Check a new sample

1. Open **Samples** and press **Check a new sample**.
2. **Who.** Choose the patient whose name is on the tube, when the blood was taken, and which machine measured it.
3. **Blood values.** Type what the machine printed (see the table below). MCH may stay empty. It is worked out for you.
4. **Recent events.** Mark a transfusion (with its date), pregnancy, or other events of the last two weeks. This is important: a missing event can cause a false alarm.
5. **Result.** Read the result and the explanation. Press **Open the case** for all details.

If the sample is locked: keep the tube, call the ward, and ask for a new sample. If it needs review: tell a pathologist.

| Value | Unit | Common adult range | What it is |
|---|---|---|---|
| Hemoglobin | g/dL | 12.0 to 17.5 | The protein that carries oxygen |
| Red cells (RBC) | million per uL | 4.0 to 5.9 | Number of red cells |
| MCV | fL | 80 to 100 | Average size of a red cell. **The best sign of a swap** |
| MCH | pg | 27 to 33 | Hemoglobin inside one red cell |
| RDW | % | 11.5 to 15.0 | How different the red cells are in size |
| White cells (WBC) | thousand per uL | 4.0 to 11.0 | Cells that fight infection |
| Platelets | thousand per uL | 150 to 450 | Cells that stop bleeding |

These ranges are for general reading only. HemaTrust does **not** use them. It uses each patient's own range.

## Pathologist

### Decide on a stopped sample

1. Open **Samples**. The most urgent samples are on top. Press one of the result groups to see only that group.
2. Press **Open** on a sample.
3. Read the decision, the reason, and **What to do now**.
4. Look at **This blood next to the patient's own history**. Each chart shows the expected range, the earlier results and this sample.
5. Look for **Possible swap partner**. It gives the code of another sample that this blood fits better. Hold that sample too.
6. Check the patient's notes, or call the ward.
7. Press **Decide on this sample**, choose one answer and write a short reason.

| Answer | Use it when | What happens |
|---|---|---|
| It is this patient's blood | You found a good explanation | Released. The sample joins the patient's history |
| Wrong blood or a bad sample | A mix-up is confirmed | Stays locked. The sample leaves the history |
| Ask a senior colleague | You are not sure | Stays on hold |
| Release anyway | Urgent care cannot wait and doubt remains | Released. The sample joins the history |

Do not write names or patient numbers in the reason.

### Check that nobody changed a record

1. Open **Audit log** and choose a record.
2. Press **Check this record**. HemaTrust makes the fingerprint again and compares it with the one on the blockchain.
3. The same fingerprint means the saved record was not changed. A different one means it was, and the failed check is logged.

If the blockchain cannot be reached, the record is compared with the copy in our own database, and the answer says so. That check is weaker. More in [06](06-blockchain-audit.md#how-to-check-a-record).

**Send waiting records** tries again to send records that did not reach the chain.
**Proof on chain** shows each confirmed record as a certificate.

## Lab director

You can do everything above, and:

* **Example cases.** Runs one of five ready-made cases. Each makes a new made-up patient and uses the real check.

| Example | What it shows | Expected result |
|---|---|---|
| A | A normal sample | Released |
| B | A swapped tube | Locked |
| C | A first-time patient | First sample |
| D | A recorded transfusion | Released, no false alarm |
| E | A pathologist releases a locked sample | Released, with a reason in the audit log |

* **Settings.** Change the review limit, the lock limit and the second opinion limit. Lower limits catch more swaps and give more false alarms. Change them only after a new accuracy study.
* **Remove the made-up patients** on the Samples page. Patients entered by staff stay.

## Everyone

* **Accuracy** shows how well HemaTrust did on **simulated** patients, and what happened in this lab so far.
* **Limits** shows what HemaTrust cannot do. Read it once.

## Questions

**Why is a good sample stopped?** A real event, such as a transfusion or bleeding, was probably not recorded. Check the notes.

**Why did it miss a swap?** Two people can have almost the same blood values. Always follow the normal rules for identifying patients.

**The result says "Fit 100". Is it surely the right patient?** No. It means the values fit well. It is not proof.

**Can I delete a decision?** No. You can add a new decision, and both stay in the audit log.
