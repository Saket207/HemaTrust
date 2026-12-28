# HemaTrust

HemaTrust helps a hospital lab notice when the blood in a tube does not belong to the patient on the label.

[![The first page of HemaTrust: a blood tube with the name Asha, and the question "Whose blood is in this tube?"](docs/images/home.jpg)](https://claude.ai/artifact/CfCLDTbAtR1z1GnScoHzox)

## [Open the live demo](https://claude.ai/artifact/CfCLDTbAtR1z1GnScoHzox)

**[Watch the 2 minute film](https://cdn.jsdelivr.net/gh/Saket207/HemaTrust@main/docs/demo.mp4)**, with voice and captions. It plays right in your browser. ([Download it](docs/demo.mp4))

It runs fully in your browser, with made-up patients and a simulated blockchain. No password is needed.

> **Research prototype, not a medical device.** It was tested on simulated patients only. 100% accuracy is not possible.

## The problem

A nurse takes blood from two patients. The labels get mixed up. The lab machine measures the blood correctly, so
every number looks normal. But the numbers belong to another person. This is called **Wrong Blood in Tube (WBIT)**.

* A College of American Pathologists study of 122 labs found it in about 0.04% of samples. That is about 1 in 2,500 ([source 1](#sources)).
* The harm can be a wrong treatment, or a transfusion of the wrong blood group.
* Many labs use a simple "delta check": an alarm rings when one value changes a lot. It also rings for many correct samples.

## How it works, in 5 questions

**1. What goes in?**
A normal blood count (CBC): seven values, such as hemoglobin and the size of the red cells. No extra test is needed.

**2. What is it compared with?**
The same patient's own earlier results. Red cell size changes slowly, so a sudden jump is a strong hint.

**3. How does it decide?**
It asks which fits better: "the same person" or "another patient". It also counts known events, such as a transfusion.
A second model, trained on simulated mix-ups, can ask for a review. It can never release a stopped tube.

**4. What does the lab see?**

| Result | Meaning |
|---|---|
| Released | The values fit this patient's history |
| Needs review | Something does not fit. A person must check |
| Locked | It looks like another patient, or a value is impossible |
| First sample | There is nothing to compare with yet |

![A stopped tube in the app. The stamp says Locked, with the reason and what to do now](docs/images/case.jpg)

**5. Who has the last word?**
A person. A pathologist (a doctor who studies blood and tissue) reads the reasons in plain words and decides.

More detail: [How the engine works](docs/03-how-the-engine-works.md).

## New patients and old reports

A first sample cannot be checked, because there is no history. HemaTrust says so, and advises a second, separate
sample before a transfusion.

A patient may bring an old report from another lab. Staff choose the PDF or a photo, and the app reads it by itself:
the patient, the lab, the date and all blood values.

![The app has read a sample report: patient number, date of birth, sex and 7 of 7 blood values](docs/images/read-report.jpg)

These rules keep it safe:

* **A person compares what was read with the paper before saving.** A computer can misread a digit in a photo.
* **An old report can raise a warning. It can never clear a tube.** Only our own lab's tests can do that.
* When the lab has three or more own results, old reports from outside are not used at all.
* Impossible values, future dates and exact copies are refused.
* The same report used for two patients gets a warning.
* One person adds the report. A different person must confirm it, by phone, by the lab's website or QR code, or from the paper original.
* The file never leaves the browser. Only its fingerprint (a short code made from the file) is kept.

**The honest limit:** we can show that a report was not changed *after* it was added. We cannot show that it was true
*before* that. A careful fake can still get in. That is why it can never clear a tube.

## Sample reports to try

The files are in [`docs/examples/`](docs/examples). Use them with **Add an old report** in the demo.
They are all made up and marked SAMPLE. None of them is a real medical report.

| Report | Patient | What it shows |
|---|---|---|
| 1. [PDF](docs/examples/sample-old-report.pdf) or [picture](docs/examples/sample-old-report.png) | DEMO-01-MAPLE | A normal old report that fits |
| 2. [PDF](docs/examples/sample-old-report-2-maple-fits.pdf) or [picture](docs/examples/sample-old-report-2-maple-fits.png) | DEMO-01-MAPLE | A second report that fits |
| 3. [PDF](docs/examples/sample-old-report-3-ivy-fits.pdf) or [picture](docs/examples/sample-old-report-3-ivy-fits.png) | DEMO-15-IVY | A report that fits |
| 4. [PDF](docs/examples/sample-old-report-4-cypress-fits-the-tube.pdf) or [picture](docs/examples/sample-old-report-4-cypress-fits-the-tube.png) | DEMO-16-CYPRESS | Fits today's tube, but not the old report already in the app |
| 5. [PDF](docs/examples/sample-old-report-5-new-patient-own-blood.pdf) or [picture](docs/examples/sample-old-report-5-new-patient-own-blood.png) | NEW-101 | A normal old report |
| 6. [PDF](docs/examples/sample-old-report-6-new-patient-other-blood.pdf) or [picture](docs/examples/sample-old-report-6-new-patient-other-blood.png) | NEW-101 | Someone else's blood, like a fake or mixed-up report |
| 7. [PDF](docs/examples/sample-old-report-7-impossible-value.pdf) or [picture](docs/examples/sample-old-report-7-impossible-value.png) | NEW-101 | An impossible value, which the app refuses |

* **The app reads the file by itself.** Choose the PDF or the picture. After a few seconds you see the patient, the date, the lab, the report number and all blood values. Compare them with the paper, then save. The file stays on your device, and only its fingerprint is saved.
* **For reports 5 to 7,** the patient NEW-101 is not in the app yet. Press **Add this patient**: the details from the report are already filled in.
* **Good to try:** add report 5, then report 6. The app warns that report 6 does not fit.

## How accurate is it?

These numbers come from **simulated patients**, not from a hospital.

| | HemaTrust | Usual delta check |
|---|---|---|
| Mix-ups found | **89.7%** | 79.1% |
| Correct samples stopped by mistake | **1.07%** (about 1 in 93) | 12.15% (about 1 in 8) |

* **Telling mix-ups from correct samples (AUROC):** 0.991. Here 0.5 is guessing and 1.0 is perfect.
* **Alarms that would be a real mix-up in daily work (PPV):** 4.0%, about 1 in 25. Real mix-ups are rare, so most alarms are false. This is why a person checks every alarm.

**100% is not possible.** Two people can have almost the same blood values, and then no blood count can tell them apart.
Every number and how it was measured: [accuracy report](ml/evaluation/results/REPORT.md). What can go wrong: [limitations](docs/11-limitations.md).

## What the blockchain does, and does not do

| It does | It does not |
|---|---|
| Keep a fingerprint of each decision that nobody can quietly edit | Find mix-ups. The comparison does that |
| Show if a saved decision was changed later | Show that the decision was right |
| Hold only fingerprints, coded references, scores and categories | Hold names, birth dates or blood values |

If the blockchain is off, the lab can keep working. The live demo uses a simulated chain. The full app uses a real local
one on your computer. More: [Blockchain audit](docs/06-blockchain-audit.md).

## Run it yourself

**The demo.** You need [Node.js](https://nodejs.org) 20 or newer. In the `frontend` folder, run `npm install` once. Then:

```bash
npm run dev:demo
```

Open <http://localhost:3000>. No server and no database are needed.

**The full app** (website, API, database and local blockchain): follow the [runbook](docs/12-runbook.md#install-one-time).

## Folder map

| Folder | What is inside |
|---|---|
| [`frontend/`](frontend) | The website and the in-browser demo (React, TypeScript) |
| [`backend/`](backend) | The API and the database code (Python, FastAPI) |
| [`ml/`](ml) | The decision engine and the accuracy study (Python) |
| [`blockchain/`](blockchain) | The audit contract (Solidity) |
| [`scripts/`](scripts) | Small helper scripts |
| [`docs/`](docs) | All documentation |

## Read more

| I want to | Page |
|---|---|
| Understand the project | [Project overview](docs/01-project-overview.md) |
| Use the app | [User manual](docs/10-user-manual.md) |
| See how the parts connect | [Architecture](docs/02-architecture.md) |
| Call the API | [API reference](docs/05-api-reference.md) |
| Check privacy and security | [Security and privacy](docs/07-security-and-privacy.md) |
| Run the tests | [Testing and evaluation](docs/09-testing-and-evaluation.md) |
| Look up a word | [Glossary](docs/glossary.md) |
| See every page | [Documentation index](docs/README.md) |

## What a hospital must connect

HemaTrust must not be used for real patients today. A hospital would first need:

1. **Real, anonymous blood count history with confirmed mix-ups**, to measure the accuracy and choose new limits.
2. **A link to the lab system**, so that samples arrive by themselves. Today they are typed in or sent to the API.
3. **Safe hosting**: a managed database with backups, HTTPS, secret keys and staff accounts.
4. **A lasting blockchain network.** The local one is lost when it stops.
5. **A silent trial, a security review and approval by the medical device regulator.**

The full list: [Before going live](docs/12-runbook.md#before-going-live).

## Sources

1. Grimm E. and others, "Blood Bank Safety Practices: Mislabeled Samples and Wrong Blood in Tube, a Q-Probes Analysis of 122 Clinical Laboratories", *Archives of Pathology & Laboratory Medicine*, 2010.
2. Normal change within one person: [EFLM Biological Variation Database](https://biologicalvariation.eu).

## Credits

* Historic photos: Library of Congress, through [rawpixel](https://www.rawpixel.com). Other photos: rawpixel public domain. Film clips: [Mixkit](https://mixkit.co).
* Design ideas from [21st.dev](https://21st.dev): the receipt printer by emiralbayrak038 and the scroll film by systra-tools.
* Built with React, Vite, Three.js, FastAPI, Hardhat and OpenZeppelin. Reports are read with pdf.js and Tesseract.js. Icons: Lucide. Fonts: Gloock, Karla and Courier Prime.

Links to every photo and clip are at the end of the story page in the demo.
