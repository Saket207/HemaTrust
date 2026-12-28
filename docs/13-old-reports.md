# 13 New patients and old reports

## The problem

HemaTrust compares blood with the patient's own earlier tests. A patient who comes for the first time has none in our lab.
But the patient may bring a report from another lab. Can we trust it? It may be wrong, belong to somebody else, or be a fake.

## The rule

> An old report can **raise a warning**. It can **never clear a tube**. Only our own lab's tests can do that.

So a fake report that fits the wrong tube gains nothing: the result does not get better. A real report that does not fit still helps, because a person then looks.

| Our own earlier trusted tests | What HemaTrust does with old reports |
|---|---|
| 0 | The result stays **First sample**. If the blood does not fit the old reports, it becomes **Needs review** |
| 1 or 2 | First it decides with our own tests only. If the blood does not fit when the old reports are added, a release becomes **Needs review** |
| 3 or more | Old reports are not used at all |

* Old reports alone never cause **Locked**.
* If the blood fits, the text says: "It fits the old reports from outside, but it is not fully checked."
* Before a transfusion, a first patient still needs a second, separate sample. An old report does not replace it.
* An old report never joins the patient's own history, the second opinion or the search for a swap partner. It gets no case of its own.

Unconfirmed reports are used too, because they can only warn. **Rejected** reports are ignored.

## Step by step

1. A staff member chooses the PDF or a photo. The browser reads it and fills in the patient, date, lab, report number and blood values. The person compares this with the paper. Without a file, everything can be typed.
2. The browser makes a **fingerprint** (SHA-256 hash) of the file. The file itself is never sent or saved.
3. The server checks the report (see below) and saves it as `UNCONFIRMED`.
4. **Another** staff member asks the other lab: by phone (on a number you find yourself, not the one on the report), on its website or QR code, or by looking at the paper original.
5. That person chooses confirmed or rejected. The one who added the report cannot do either: rejecting would also switch off its warning.
6. Each step writes an audit entry and sends its fingerprint to the blockchain.

## How a file is read

* Everything happens in the browser, also the text recognition (`pdf.js` and `tesseract.js`, files in `frontend/public/reader`). Nothing is sent to another service.
* A PDF with real text is read exactly. For a photo or a scan the letters are recognised, so a digit can be wrong. Because of this, a person must tick "I compared these details with the paper" before saving.
* The app looks for the patient number in the list. A patient is chosen only if the birth date is the same too. If the patient is new, one button adds them.
* What is not found stays empty and is named. The app also warns about impossible values, and when hemoglobin, red cell count and hemoglobin per cell do not belong together.
* It works with common English layouts. Handwriting, other languages and blurred photos may not work: then type the details.

## Checks when a report is added

| Result | When |
|---|---|
| Refused (422) | The date is in the future or before birth, a value is impossible, or there are no blood values |
| Refused (409) | This patient already has it: the same lab and report number, the same file, or the same values and date |
| Saved with a warning | The same file or report number was added for another patient. The values do not fit the patient's other reports. The report is more than 2 years old |

The warning never says who the other patient is.

## What goes on the blockchain

Only hashes and one of three words: `OUTSIDE_REPORT_ADDED`, `OUTSIDE_REPORT_CONFIRMED`, `OUTSIDE_REPORT_REJECTED`. Never the lab, the report number or a value.
If the chain is off, the work goes on and the entry waits.

**Check this record** makes the fingerprint of the saved report again. A changed value, date, lab or number is found.

## The honest limit

The blockchain shows that a report was not changed **after** it was added. It cannot show that the report was true **before** that.
A careful fake can still get in. That is why it can never clear a tube.

A fake or wrong report can also cause a false alarm. Then a person looks at the tube, which costs time but is safe.
Two staff members who work together can also reject a good report. The audit log shows who did it.

A new, confirmed or rejected report does not change decisions that were already made. Run the check again with `POST /api/v1/verification/verify/{report_id}`.

## Where the code is

| Part | File |
|---|---|
| Rule in the decision | `_check_against_outside_reports` in `backend/app/services/verification_service.py` |
| Adding, checks, confirming | `backend/app/services/outside_report_service.py` |
| API | `backend/app/api/outside_reports.py`, see [05](05-api-reference.md#old-reports-from-another-lab) |
| Columns | `cbc_reports`, see [04](04-data-model.md#cbc_reports) |
| Tests | `backend/tests/test_outside_reports.py` |
