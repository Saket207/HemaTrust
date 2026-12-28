import React from 'react';
import { Ban, Check, Minus, TriangleAlert } from 'lucide-react';
import { StatusBadge, type Tone } from '../components/status';
import { IS_DEMO } from '../demo/isDemo';
import { BLOOD_VALUES } from '../utils/bloodValues';
import { CardDrawing, CompareDrawing, MachineDrawing, WORD_DRAWINGS } from './drawings';
import { HashToy } from './HashToy';
import { Key, Steps, Tip, TryIt } from './parts';
import { WorkedExample } from './WorkedExample';
import { WORDS } from './words';

export interface Chapter {
  id: string;
  title: string;
  body: React.ReactNode;
}

const usual = (key: string) => {
  const v = BLOOD_VALUES.find((b) => b.key === key)!;
  return `Usual in adults: ${v.usual[0]} to ${v.usual[1]} ${v.unit}`;
};

const MAY: [string, boolean, boolean, boolean][] = [
  ['Add patients and check samples', true, true, true],
  ['Open every case and the audit log', true, true, true],
  ['Decide on a stopped sample', false, true, true],
  ['Send a record to the chain by hand', false, true, true],
  ['Change the decision limits', false, false, true],
];
const YesNo: React.FC<{ yes: boolean }> = ({ yes }) =>
  yes
    ? <span className="m-yes"><Check size={20} strokeWidth={3} aria-hidden="true" /> Yes</span>
    : <span className="m-no"><Minus size={20} aria-hidden="true" /> No</span>;

const STAMPS: [Tone, string, string][] = [
  ['released', "The values fit this patient's own earlier results.", 'Nothing. The result can go to the doctor.'],
  ['review', 'Something does not fit, but it is not clear why.', 'A pathologist reads the patient notes, then decides.'],
  ['locked', "The values look very much like someone else's blood, or a value is impossible.", 'Do not release. Put the tube aside, call the ward, take a new sample.'],
  ['first', 'There is no earlier result to compare with.', 'Nothing is wrong. Before a transfusion, take a second sample at another time.'],
];

const QUESTIONS: [string, React.ReactNode][] = [
  ['Does this replace the lab staff?', 'No. It points at samples that look wrong. A person decides about every stopped sample.'],
  ['Why not just check the blood group?', 'A blood count does not include the blood group, and many people share the same group. HemaTrust uses numbers the lab has already measured, so it needs no extra blood and no extra test.'],
  ['The patient really did change. Will the sample be stopped?', 'Maybe. Tell HemaTrust about transfusions, bleeding, treatment or pregnancy when you enter the sample. It then allows more change in the values that such an event can move.'],
  ['What happens to a sample that was stopped?', "It is left out of the patient's history until a person says it is good. A wrong sample cannot spoil the next check."],
  ['Two tubes were swapped. Is the other patient safe too?', 'HemaTrust looks at patients whose blood was taken within 36 hours. If the sample fits one of them much better, the case shows the code of that other sample, so both can be held.'],
  ['Is my patient data on a public chain?', 'No. Only a fingerprint, a coded sample reference, the decision and the score are written there. No name, no hospital number, no blood values.'],
  ['What if the chain is not running?', 'The check still works and the decision is not delayed. The record waits, and can be sent to the chain later from the audit log.'],
  ['Do I need a crypto wallet?', IS_DEMO ? 'No. The demo has its own demo wallet, and the blockchain is simulated in this browser.' : 'No. The system writes its own entries. A wallet is only needed if you want to send a waiting record by hand.'],
  ...(IS_DEMO
    ? [['Where does this demo keep my data?', 'Only in this browser tab. All patients are made up, nothing is sent to a server, and the chain is simulated.'] as [string, React.ReactNode]]
    : []),
  ['Can a hospital use this today?', 'No. It is a research prototype, tested only on simulated patients. It would first need tests on real past results, a silent trial and permission from the regulator.'],
];

export const CHAPTERS: Chapter[] = [
  {
    id: 'what',
    title: 'What this is',
    body: (
      <>
        <p className="m-big">
          Sometimes the blood in a tube is not from the person on the label. The lab measures it perfectly, but the numbers
          belong to someone else. The doctor may then give the wrong treatment, or the wrong blood.
        </p>
        <p>
          Studies find this in about 1 of every 2,000 to 2,500 samples. It is hard to see, because every number can look
          normal. HemaTrust compares each new blood count with the same patient's own earlier results and asks one question:
          is this really the same person?
        </p>
        <CompareDrawing />
        <p>If the answer looks like "no", the result is held until a person has looked at it. Every decision is written in a log that shows later changes.</p>
        <Tip>HemaTrust is a research prototype. It helps people decide. It is not a medical device.</Tip>
      </>
    ),
  },
  {
    id: 'words',
    title: 'Words you will meet',
    body: (
      <>
        <p>You do not need to learn these. Come back here when you meet one.</p>
        <dl className="m-words">
          {WORDS.map((w) => (
            <div key={w.id}>
              {WORD_DRAWINGS[w.id]}
              <dt>{w.word} <span>{w.full}</span></dt>
              <dd>{w.line}{w.value && <small>{usual(w.value)}</small>}</dd>
            </div>
          ))}
        </dl>
      </>
    ),
  },
  {
    id: 'enter',
    title: 'Get in',
    body: (
      <>
        {IS_DEMO ? (
          <Steps
            items={[
              ['Open the app', <>Press the button below, or <Key>Open the app</Key> at the top of this page.</>],
              ['Choose who you are', <>Press one of the three cards. No password is needed. Start as <Key>Lab director</Key> if you want to try everything.</>],
              ['Look around', <>You land on the sample tray. The tabs open every other page. On a phone they are at the bottom, and the rest is under <Key>Menu</Key>.</>],
            ]}
          />
        ) : (
          <Steps
            items={[
              ['Open the app', <>Press the button below, or <Key>Open the app</Key> at the top of this page.</>],
              ['Sign in', <>Use the name and password your lab gave you. On a development server there are three test accounts: <Key>tech</Key>, <Key>pathologist</Key> and <Key>admin</Key>. Their password is the DEMO_PASSWORD setting of that server.</>],
              ['Look around', <>You land on the sample tray. The tabs open every other page. On a phone they are at the bottom, and the rest is under <Key>Menu</Key>.</>],
            ]}
          />
        )}
        <div className="b-table-wrap" tabIndex={0} role="region" aria-label="What each role may do">
          <table className="b-table b-stack">
            <caption>Who may do what</caption>
            <thead><tr><th scope="col">Task</th><th scope="col">Lab technician</th><th scope="col">Pathologist</th><th scope="col">Lab director</th></tr></thead>
            <tbody>
              {MAY.map(([task, ...roles]) => <tr key={task}><th scope="row">{task}</th>{roles.map((yes, i) => <td key={i} data-label={['Lab technician', 'Pathologist', 'Lab director'][i]}><YesNo yes={yes} /></td>)}</tr>)}
            </tbody>
          </table>
        </div>
        <TryIt route="queue">Open the app</TryIt>
      </>
    ),
  },
  {
    id: 'patient',
    title: 'Add a patient',
    body: (
      <>
        <div className="m-with-side">
          <Steps
            items={[
              ['Press "Add a patient"', <>It is at the top of the <Key>Samples</Key> page.</>],
              ['The number comes by itself', 'HemaTrust gives every patient their own number when you save. It never changes. Does the wristband already have a number? Tick the box and type it.'],
              ['Fill in birth date and sex', 'Blood values differ between men, women and children.'],
              ['Press "Save the patient"', <>Then press <Key>Check their first sample</Key> to go straight on.</>],
            ]}
          />
          <CardDrawing />
        </div>
        <TryIt route="queue">Add a patient now</TryIt>
      </>
    ),
  },
  {
    id: 'sample',
    title: 'Check a sample',
    body: (
      <>
        <div className="m-with-side">
          <Steps
            items={[
              ['Press "Check a new sample"', <>On the <Key>Samples</Key> page.</>],
              ['Choose the patient on the label', 'Then say when the blood was taken and which machine counted it.'],
              ['Copy the numbers from the machine', <>Seven values. You may leave MCH empty. Just trying? Press <Key>The right blood</Key> or <Key>A swapped tube</Key> and the numbers are filled in for you.</>],
              ['Say if something happened', 'A transfusion, bleeding, surgery, treatment or pregnancy in the last two weeks. This avoids false alarms.'],
              ['Press "Check this sample"', 'You see each test as it runs, and then the stamp.'],
            ]}
          />
          <MachineDrawing />
        </div>
        <Tip>In a hurry? Press <Key>Example cases</Key> at the top of the app (on a phone, open <Key>Menu</Key> first). Each example makes a new made-up patient and runs the real check.</Tip>
        <TryIt route="queue">Check a sample now</TryIt>
      </>
    ),
  },
  {
    id: 'result',
    title: 'Read the result',
    body: (
      <>
        <p>Every sample gets one of four stamps. Each has its own colour, sign and word.</p>
        <ul className="m-stamps">
          {STAMPS.map(([tone, means, todo]) => (
            <li key={tone} className={`wk-tone-${tone}`}>
              <StatusBadge tone={tone} />
              <p>{means}</p>
              <p><b>What to do:</b> {todo}</p>
            </li>
          ))}
        </ul>
        <p>
          Press <Key>Open</Key> to see why. The case page shows each value next to the patient's own band, says in plain words
          how likely someone else's blood is, and tells you the next step.
        </p>
        <p>The "fit" is a percentage. 99% means the blood fits this patient very well. A low number means it probably does not. A first sample has no fit, because there is nothing to compare with.</p>
      </>
    ),
  },
  {
    id: 'review',
    title: 'Review a stopped sample',
    body: (
      <>
        <Steps
          items={[
            ['Sign in as pathologist or lab director', 'A lab technician can look, but not decide.'],
            ['Open the stopped sample', <>Stopped samples are at the top of the <Key>Samples</Key> page.</>],
            ['Look for an explanation', 'Read the patient notes. Was there a transfusion, bleeding, surgery or a drip that nobody recorded? Check the tube and call the ward if you must.'],
            ['Press the decision button and choose one of four', 'Write a short reason. Your choice, your role and the time go into the audit log.'],
          ]}
        />
        <div className="b-table-wrap" tabIndex={0} role="region" aria-label="The four choices">
          <table className="b-table b-stack">
            <caption>The four choices</caption>
            <thead><tr><th scope="col">Choose</th><th scope="col">When</th><th scope="col">What happens</th></tr></thead>
            <tbody>
              <tr><th scope="row">It is this patient's blood</th><td data-label="When">You found a good explanation.</td><td data-label="What happens">The result is released and joins the patient's history.</td></tr>
              <tr><th scope="row">Wrong blood or a bad sample</th><td data-label="When">The tube is someone else's, or the sample is spoiled.</td><td data-label="What happens">It stays locked and leaves the history. Take a new sample.</td></tr>
              <tr><th scope="row">Ask a senior colleague</th><td data-label="When">You are not sure.</td><td data-label="What happens">It stays on hold.</td></tr>
              <tr><th scope="row">Release anyway</th><td data-label="When">Urgent care cannot wait and some doubt remains.</td><td data-label="What happens">It is released, and the log shows it was an override.</td></tr>
            </tbody>
          </table>
        </div>
        <TryIt route="queue">Go to the samples</TryIt>
      </>
    ),
  },
  {
    id: 'outside',
    title: 'Add an old report',
    body: (
      <>
        <p>A new patient often brings a report from another lab. It can help, but nobody in your lab measured that blood. So one rule is fixed:</p>
        <div className="m-rule">
          <div className="is-can"><TriangleAlert size={28} aria-hidden="true" /><p><b>It can warn.</b> If today's blood does not fit the old report, the tube goes to review.</p></div>
          <div className="is-never"><Ban size={28} aria-hidden="true" /><p><b>It can never clear a tube.</b> Only your own lab's tests can do that.</p></div>
        </div>
        <Steps
          items={[
            ['Press "Add an old report"', <>On the <Key>Samples</Key> page. You can also do it right after you add a patient.</>],
            ['Choose the PDF or a photo', 'HemaTrust reads it on your device and fills in everything: the patient, the lab, the report number, the date and the blood values. The file itself is not uploaded and not stored.'],
            ['Compare it with the paper', 'A computer can misread a digit. Correct it if needed, then tick the box. No file? Then type everything by hand.'],
            ['Press "Save the old report"', 'HemaTrust refuses impossible values, wrong dates and exact copies. If something looks odd, it keeps the report and writes a warning on it. The report now counts as "not confirmed".'],
            ['Ask a second person to check it', <>On the patient's case page they press <Key>Confirm or reject</Key>, after they have called the other lab, used its website or QR code, or looked at the paper original. The person who added the report cannot confirm it.</>],
          ]}
        />
        <p>Once your own lab has three earlier results for the patient, old outside reports are not used any more.</p>

        <h3>What if it is the patient's first test?</h3>
        <p>
          Then your lab has nothing to compare with, and the stamp says <b>First sample</b>. An old report does not change that.
          If it fits, you will read that it fits but is not fully checked. If it does not fit, the tube goes to review. Either way,
          take a second sample at another time before a transfusion.
        </p>

        <h3>What if an old report is fake?</h3>
        <p>
          HemaTrust looks for simple tricks: the same file or report number used for another patient, a copy, or values that do
          not fit the patient's other reports. The second person's call to the other lab finds more.
        </p>
        <p>
          But a careful fake can still get in. The blockchain shows that a report was not changed <b>after</b> it was added. It
          cannot show that the report was true <b>before</b> that. This is why an outside report can never clear a tube.
        </p>
        <TryIt route="queue">Go to the samples</TryIt>
      </>
    ),
  },
  {
    id: 'audit',
    title: 'Check the audit log',
    body: (
      <>
        <p>The log keeps one line for every decision. Each line has a fingerprint: a code made from the record. The same code is written on a chain, a shared log where entries can be added but not edited.</p>
        <HashToy />
        <Steps
          items={[
            ['Open "Audit log"', 'The newest decision is at the top.'],
            ['Press "Check this record"', <>HemaTrust makes the fingerprint again from the saved record and puts it next to the sealed one. Teal means <b>match</b>. Red means <b>broken</b>: someone changed the record.</>],
            ['Try to cheat', <>As lab director, press <Key>Try changing a record (demo)</Key>. The change shows at once.</>],
            ['See the certificates', <>The page <Key>Proof on chain</Key> shows every sealed decision with its transaction id.</>],
          ]}
        />
        <TryIt route="audit">Open the audit log</TryIt>
      </>
    ),
  },
  {
    id: 'how',
    title: 'How it decides',
    body: (
      <>
        <p>Follow one tube through all six stations. First with the wrong blood in it, then with the right one.</p>
        <WorkedExample />
      </>
    ),
  },
  {
    id: 'cannot',
    title: 'What it cannot do',
    body: (
      <>
        <ul className="m-cannot">
          <li><b>It cannot catch every swap.</b> Two people can have almost the same blood values.</li>
          <li><b>It rings for good samples too.</b> Swaps are so rare that most alarms are false. That is why a person checks each one.</li>
          <li><b>It cannot check a first sample.</b> There is nothing to compare with.</li>
          <li><b>It has never seen a real patient.</b> All accuracy numbers come from simulated patients.</li>
          <li><b>It cannot prove that an old report from another lab is true.</b> So such a report can warn, but never clear a tube.</li>
          <li><b>The chain does not prove that a record is right.</b> Only that nobody changed it afterwards.</li>
        </ul>
        <div className="m-tries">
          <TryIt route="limitations">All limits, and what to do instead</TryIt>
          <TryIt route="monitoring">See the accuracy numbers</TryIt>
        </div>
      </>
    ),
  },
  {
    id: 'questions',
    title: 'Questions people ask',
    body: (
      <div className="m-faq">
        {QUESTIONS.map(([q, a]) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}
      </div>
    ),
  },
];
