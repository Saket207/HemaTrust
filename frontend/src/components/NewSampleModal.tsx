import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, Check, TestTube } from 'lucide-react';
import { api } from '../services/api';
import type { PatientOption, VerificationData } from '../types';
import { IS_DEMO } from '../demo/isDemo';
import { BLOOD_VALUES, checkTyped, formatSuspicion, likelihoodWords, readLog10, readableError, type ValueKey } from '../utils/bloodValues';
import { EMPTY_VALUES, makeExample, type TypedValues } from '../utils/exampleSamples';
import { Dialog } from './Dialog';
import { PatientPicker } from './PatientPicker';
import { STATUS, Stamp, toneOf } from './status';
import { ValueFields } from './ValueFields';
import '../styles/workspace/forms.css';

interface NewSampleModalProps {
  initialPatientId?: string | null;
  onClose: () => void;
  onSampleVerified: (result: { verification: VerificationData }) => void;
  onOpenCase: (verificationId: string) => void;
}

const EVENTS: [string, string][] = [
  ['ACUTE_BLEEDING', 'Heavy bleeding'],
  ['SURGERY', 'Surgery'],
  ['CHEMOTHERAPY', 'Chemotherapy (cancer medicine)'],
  ['INFECTION_OR_SEPSIS', 'Serious infection'],
  ['DIALYSIS_OR_IV_FLUIDS', 'Dialysis or fluids by drip'],
  ['IRON_THERAPY', 'Iron treatment'],
  ['B12_FOLATE_THERAPY', 'Vitamin B12 or folate treatment'],
];
const STEPS = ['Who', 'Blood values', 'Recent events', 'Result'];
const MACHINES: [string, string][] = [
  ['Manual-Lab-Ingestion', 'Typed in by hand'],
  ['Sysmex-XN-9000-01', 'Sysmex XN-9000'],
  ['Beckman-DxH-900-02', 'Beckman Coulter DxH 900'],
  ['Abbott-Alinity-h01', 'Abbott Alinity h-series'],
];

/** datetime-local wants the time on this computer, not UTC. */
const localNow = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);

type Errors = Partial<Record<ValueKey | 'patient' | 'collected' | 'transfusion' | 'send' | 'example', string>>;

export const NewSampleModal: React.FC<NewSampleModalProps> = ({ initialPatientId, onClose, onSampleVerified, onOpenCase }) => {
  const [step, setStep] = useState(0);
  const [patients, setPatients] = useState<PatientOption[] | null>(null);
  const [patient, setPatient] = useState<PatientOption | null>(null);
  const [collectedAt, setCollectedAt] = useState(localNow);
  const [machine, setMachine] = useState(MACHINES[0][0]);
  const [values, setValues] = useState<TypedValues>(EMPTY_VALUES);
  const [transfusion, setTransfusion] = useState(false);
  const [transfusionDate, setTransfusionDate] = useState('');
  const [pregnant, setPregnant] = useState(false);
  const [events, setEvents] = useState<string[]>([]);
  const [errors, setErrors] = useState<Errors>({});
  const [example, setExample] = useState<'match' | 'swap' | null>(null);
  const [filling, setFilling] = useState<'match' | 'swap' | null>(null);
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<VerificationData | null>(null);
  const [shownStages, setShownStages] = useState(0);
  const body = useRef<HTMLDivElement>(null);

  // Each step starts at its own heading, for the keyboard and for screen readers.
  const firstRender = useRef(true);
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    body.current?.closest('.wk-dialog-body')?.scrollTo({ top: 0 });
    body.current?.querySelector<HTMLElement>('[data-step-title]')?.focus();
  }, [step]);

  // The answer is already here. The stages are ticked one after the other so that people can read them.
  useEffect(() => {
    if (!result || shownStages >= 4) return;
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const timer = setTimeout(() => setShownStages((n) => n + 1), calm ? 0 : 380);
    return () => clearTimeout(timer);
  }, [result, shownStages]);

  const focusField = (name: string) => requestAnimationFrame(() => body.current?.querySelector<HTMLElement>(`[data-field="${name}"]`)?.focus());

  const setValue = (key: ValueKey, text: string) => {
    setValues((v) => ({ ...v, [key]: text }));
    if (errors[key]) setErrors((e) => ({ ...e, [key]: undefined }));
  };

  const validate = (which: number): boolean => {
    const next: Errors = {};
    if (which === 0) {
      if (!patient) next.patient = 'Choose the patient whose name is on the tube.';
      if (!collectedAt) next.collected = 'Choose when the blood was taken.';
      else if (new Date(collectedAt).getTime() > Date.now() + 60000) next.collected = 'This time is in the future.';
    }
    if (which === 1) {
      BLOOD_VALUES.forEach((v) => {
        const problem = checkTyped(v, values[v.key], v.key !== 'mch');
        if (problem) next[v.key] = problem;
      });
    }
    if (which === 2 && transfusion && !transfusionDate) next.transfusion = 'Choose the date of the transfusion.';
    setErrors(next);
    const first = Object.keys(next)[0];
    if (first) focusField(first);
    return !first;
  };

  const fill = async (kind: 'match' | 'swap', forPatient: PatientOption | null) => {
    setFilling(kind);
    setErrors({});
    try {
      const made = await makeExample(kind, forPatient?.id ?? null);
      if (!forPatient) {
        const found = patients?.find((p) => p.id === made.patientId) ?? (await api.listPatients(undefined, 1, 100)).items.find((p: PatientOption) => p.id === made.patientId);
        if (!found) throw new Error('The example patient was not found. Choose a patient from the list.');
        setPatient(found);
      }
      setCollectedAt(localNow());
      setValues(made.values);
      setExample(kind);
      setStep(1);
    } catch (err) {
      setErrors({ example: readableError(err, 'The example could not be made.') });
    } finally {
      setFilling(null);
    }
  };

  const send = async () => {
    if (!patient) return;
    setStep(3);
    setChecking(true);
    setErrors({});
    setShownStages(0);
    try {
      const number = (key: ValueKey) => Number(values[key]);
      const res = await api.ingestAndVerifySample({
        patient_id: patient.id,
        collected_at: new Date(collectedAt).toISOString(),
        analyzer_id: machine,
        hemoglobin: number('hemoglobin'),
        rbc: number('rbc'),
        mcv: number('mcv'),
        mch: values.mch.trim() ? number('mch') : Number(((number('hemoglobin') * 10) / number('rbc')).toFixed(2)),
        rdw: number('rdw'),
        wbc: number('wbc'),
        platelets: number('platelets'),
        recent_transfusion: transfusion,
        transfusion_date: transfusion ? transfusionDate : null,
        pregnancy_status: pregnant ? 'PREGNANT' : patient.sex === 'MALE' ? 'NOT_APPLICABLE' : 'UNKNOWN',
        clinical_flags: events,
        is_demo: patient.is_demo,
      });
      setResult(res.verification);
      onSampleVerified(res);
    } catch (err) {
      setErrors({ send: readableError(err, 'The check did not finish. Nothing was released.') });
      setStep(2);
    } finally {
      setChecking(false);
    }
  };

  const next = () => {
    if (!validate(step)) return;
    if (step === 2) send();
    else setStep(step + 1);
  };

  const hgb = Number(values.hemoglobin);
  const rbc = Number(values.rbc);
  const mch = hgb > 0 && rbc > 0 ? (hgb * 10) / rbc : null;
  const mchOdd = mch !== null && values.mch.trim() !== '' && Math.abs(Number(values.mch) - mch) > 1.5;

  const evidence = result?.explanation?.evidence;
  const problems = evidence?.plausibility_problems?.length ?? 0;
  const used = evidence?.prior_samples_used ?? 0;
  const second = evidence?.second_opinion_probability;
  const stages = [
    { title: 'Are the values possible?', answer: problems > 0 ? 'No. At least one is not.' : 'Yes, all of them.' },
    { title: 'Do they fit the earlier results?', answer: used > 0 ? `Compared with ${used} earlier ${used === 1 ? 'result' : 'results'}.` : 'There is no earlier result yet.' },
    { title: 'What does the second opinion say?', answer: second !== null && second !== undefined ? `The model is ${formatSuspicion(second)} suspicious.` : 'Not used for this sample.' },
    { title: 'Is the decision saved?', answer: 'Yes. Its fingerprint goes to the audit log.' },
  ];
  const done = result !== null && shownStages >= stages.length;
  const tone = result ? toneOf(result.routing_decision) : 'review';
  const log10 = result ? readLog10(result) : null;

  const canTryExamples = IS_DEMO || patients?.some((p) => p.is_demo);
  const exampleButtons = (forPatient: PatientOption | null) => (
    <div className="wk-example">
      <div>
        <b>{forPatient ? 'Fill with an example' : 'Just want to try it?'}</b>
        <span>{forPatient ? 'Values for this made-up patient.' : 'We choose a made-up patient and fill in the values.'}</span>
      </div>
      <button type="button" className="ht-btn" disabled={filling !== null} aria-pressed={example === 'match'} onClick={() => fill('match', forPatient)}>
        {filling === 'match' ? 'Filling...' : 'The right blood'}
      </button>
      <button type="button" className="ht-btn" disabled={filling !== null} aria-pressed={example === 'swap'} onClick={() => fill('swap', forPatient)}>
        {filling === 'swap' ? 'Filling...' : 'A swapped tube'}
      </button>
      {errors.example && <p className="wk-error" role="alert">{errors.example}</p>}
    </div>
  );

  const footer =
    step === 3 ? (
      done && result && (
        <>
          <button type="button" className="ht-btn" onClick={onClose}>Close</button>
          <button type="button" className="ht-btn ht-btn-primary" onClick={() => { onClose(); onOpenCase(result.id); }}>
            Open the case <ArrowRight size={18} aria-hidden="true" />
          </button>
        </>
      )
    ) : (
      <>
        <button type="button" className="ht-btn" onClick={step === 0 ? onClose : () => { setErrors({}); setStep(step - 1); }}>{step === 0 ? 'Cancel' : 'Back'}</button>
        {step === 1 && example && <button type="button" className="ht-btn" onClick={next}>Add recent events</button>}
        <button type="button" className="ht-btn ht-btn-primary" onClick={step === 1 && example ? () => validate(1) && send() : next}>
          {step === 2 || (step === 1 && example) ? 'Check this sample' : 'Next'} <ArrowRight size={18} aria-hidden="true" />
        </button>
      </>
    );

  return (
    <Dialog title="Check a new sample" icon={<TestTube size={22} />} size="lg" onClose={onClose} footer={footer || undefined}>
      <ol className="wk-steps">
        {STEPS.map((name, i) => (
          <li key={name} aria-current={i === step ? 'step' : undefined} className={i < step ? 'is-done' : undefined}>
            <span>{i < step ? <Check size={16} aria-label="Done:" /> : i + 1}</span>{name}
          </li>
        ))}
      </ol>

      <div ref={body} className="wk-form">
        {step === 0 && (
          <>
            {canTryExamples && exampleButtons(null)}
            <PatientPicker
              legend="Whose name is on the tube?" value={patient} initialPatientId={initialPatientId} error={errors.patient} onLoaded={setPatients}
              onPick={(p) => { if (p.id !== patient?.id) { setValues(EMPTY_VALUES); setExample(null); } setPatient(p); setErrors({}); }}
            />
            <div className="wk-two">
              <div className="wk-field">
                <label htmlFor="wk-when">When was the blood taken?</label>
                <input
                  id="wk-when" data-field="collected" className="ht-input" type="datetime-local" max={localNow()} value={collectedAt}
                  onChange={(e) => setCollectedAt(e.target.value)} aria-invalid={!!errors.collected} aria-describedby={errors.collected ? 'wk-when-error' : undefined}
                />
                {errors.collected && <p id="wk-when-error" className="wk-error">{errors.collected}</p>}
              </div>
              <div className="wk-field">
                <label htmlFor="wk-machine">Which blood machine?</label>
                <select id="wk-machine" className="ht-input" value={machine} onChange={(e) => setMachine(e.target.value)}>
                  {MACHINES.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
                </select>
              </div>
            </div>
          </>
        )}

        {step === 1 && (
          <>
            <h3 className="wk-step-title" tabIndex={-1} data-step-title>What did the machine print?</h3>
            {patient && (IS_DEMO || patient.is_demo) && exampleButtons(patient)}
            {example && (
              <p className="wk-note" role="status">
                {example === 'match'
                  ? `These values are close to the earlier results of ${patient?.mrn}.`
                  : `The label says ${patient?.mrn}, but these values belong to another made-up patient.`}
              </p>
            )}
            <ValueFields
              values={values} errors={errors} onChange={setValue}
              onLeave={(v) => values[v.key].trim() && setErrors((e) => ({ ...e, [v.key]: checkTyped(v, values[v.key], v.key !== 'mch') }))}
              placeholder={(v) => (v.key === 'mch' && mch !== null ? `${mch.toFixed(1)} (worked out)` : undefined)}
              hint={(v) => {
                if (v.key !== 'mch') return undefined;
                return mchOdd ? `Does not match hemoglobin and red cells (${mch!.toFixed(1)}). Check it.` : 'You can leave this empty.';
              }}
            />
          </>
        )}

        {step === 2 && (
          <>
            <h3 className="wk-step-title" tabIndex={-1} data-step-title>Did something happen in the last two weeks?</h3>
            <p className="wk-lead">These events really change the blood. If we know about them, we can avoid a false alarm. Nothing to add? Just check the sample.</p>
            <div className="wk-event-list">
              <label className="wk-check"><input type="checkbox" checked={transfusion} onChange={(e) => setTransfusion(e.target.checked)} /> Blood transfusion</label>
              {transfusion && (
                <div className="wk-field wk-event-date">
                  <label htmlFor="wk-tdate">Date of the transfusion</label>
                  <input
                    id="wk-tdate" data-field="transfusion" type="date" className="ht-input" max={localNow().slice(0, 10)} value={transfusionDate}
                    onChange={(e) => setTransfusionDate(e.target.value)} aria-invalid={!!errors.transfusion} aria-describedby={errors.transfusion ? 'wk-tdate-error' : undefined}
                  />
                  {errors.transfusion && <p id="wk-tdate-error" className="wk-error">{errors.transfusion}</p>}
                </div>
              )}
              {EVENTS.map(([id, name]) => (
                <label key={id} className="wk-check">
                  <input type="checkbox" checked={events.includes(id)} onChange={() => setEvents((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]))} /> {name}
                </label>
              ))}
              {patient?.sex !== 'MALE' && (
                <label className="wk-check"><input type="checkbox" checked={pregnant} onChange={(e) => setPregnant(e.target.checked)} /> The patient is pregnant</label>
              )}
            </div>
            {errors.send && <p className="wk-error" role="alert">{errors.send}</p>}
          </>
        )}

        {step === 3 && (
          <div className="wk-run">
            <div className="wk-run-tube" aria-hidden="true" style={{ '--fill': checking ? 0.12 : shownStages / stages.length } as React.CSSProperties}><i /></div>
            <div>
              <h3 className="wk-step-title" tabIndex={-1} data-step-title>{done ? `The result for ${patient?.mrn}` : 'Checking the sample...'}</h3>
              <ul className="wk-stages">
                {stages.map((s, i) => (
                  <li key={s.title} className={i < shownStages ? 'is-done' : undefined}>
                    <span aria-hidden="true">{i < shownStages && <Check size={17} />}</span>
                    <div><b>{s.title}</b>{i < shownStages && <p>{s.answer}</p>}</div>
                  </li>
                ))}
              </ul>
            </div>
            <div className={`wk-run-result${done ? ' is-done' : ''}`} role="status">
              {done && (
                <>
                  <Stamp tone={tone} />
                  <p>
                    {STATUS[tone].meaning}
                    {log10 !== null && <> The values are <b>{likelihoodWords(log10)}</b>.</>}
                  </p>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </Dialog>
  );
};
