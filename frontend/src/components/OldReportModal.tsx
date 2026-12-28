import React, { useEffect, useRef, useState } from 'react';
import { FileInput, FileUp, UserPlus } from 'lucide-react';
import { api } from '../services/api';
import type { OutsideReport, PatientOption } from '../types';
import type { ReadReport } from '../reading/readReport';
import { BLOOD_VALUES, checkTyped, formatDate, readableError, sexWord, type ValueKey } from '../utils/bloodValues';
import { EMPTY_VALUES, type TypedValues } from '../utils/exampleSamples';
import { fingerprintOfFile } from '../utils/fileFingerprint';
import { Dialog } from './Dialog';
import { InfoButton } from './InfoButton';
import { OutsideBadge } from './OutsideBadge';
import { PatientPicker } from './PatientPicker';
import { ValueFields } from './ValueFields';
import '../styles/workspace/forms.css';
import '../styles/workspace/reading.css';

type KnownPatient = Pick<PatientOption, 'id' | 'mrn' | 'date_of_birth'> & { sex?: string };

interface OldReportModalProps {
  /** Leave out to let the person choose a patient first */
  patient?: KnownPatient;
  onClose: () => void;
  onSaved?: (report: OutsideReport) => void;
  /** When given, the last screen offers to check a new sample of this patient */
  onCheckSample?: (patientId: string) => void;
}

type Errors = Partial<Record<ValueKey | 'patient' | 'date' | 'lab' | 'number' | 'file' | 'values' | 'checked' | 'send', string>>;

const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);

/** The paper has a date but mostly no time. Noon is a fair guess, but never a time in the future. */
const takenAt = (date: string) => new Date(Math.min(new Date(`${date}T12:00:00`).getTime(), Date.now() - 60000)).toISOString();

export const OldReportModal: React.FC<OldReportModalProps> = ({ patient: known, onClose, onSaved, onCheckSample }) => {
  /** The form is open: a file was read, or the person types by hand */
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<PatientOption | null>(null);
  const [choosing, setChoosing] = useState(true);
  const [newNumber, setNewNumber] = useState('');
  const [adding, setAdding] = useState(false);
  const [date, setDate] = useState('');
  const [lab, setLab] = useState('');
  const [number, setNumber] = useState('');
  const [file, setFile] = useState<{ name: string; hash: string } | null>(null);
  const [read, setRead] = useState<ReadReport | null>(null);
  const [reading, setReading] = useState<number | null>(null);
  const [zoom, setZoom] = useState(false);
  const [checked, setChecked] = useState(false);
  const [values, setValues] = useState<TypedValues>(EMPTY_VALUES);
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<OutsideReport | null>(null);
  const body = useRef<HTMLDivElement>(null);
  const patient: KnownPatient | null = known ?? picked;

  // The reading tools load while the person looks for the file.
  useEffect(() => {
    const tools = import('../reading/readReport');
    tools.then((t) => t.warmUp());
    return () => { tools.then((t) => t.coolDown()); };
  }, []);

  const firstRender = useRef(true);
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    body.current?.closest('.wk-dialog-body')?.scrollTo({ top: 0 });
    body.current?.querySelector<HTMLElement>('[data-step-title]')?.focus();
  }, [open, read, saved]);

  const fail = (next: Errors) => {
    setErrors(next);
    const first = Object.keys(next)[0];
    if (first) requestAnimationFrame(() => body.current?.querySelector<HTMLElement>(`[data-field="${first}"]`)?.focus());
    return !!first;
  };
  const clear = (field: keyof Errors) => setErrors((e) => (e[field] ? { ...e, [field]: undefined } : e));

  /** Reads the file and fills in the whole form, also the patient. */
  const chooseFile = async (chosen: File | undefined) => {
    if (!chosen) return;
    setErrors({});
    setReading(0);
    let hash = '';
    try {
      hash = await fingerprintOfFile(chosen);
    } catch (err) {
      // No fingerprint on a page without https. The report can still be read.
      if (globalThis.crypto?.subtle) {
        setErrors({ file: err instanceof Error ? err.message : 'This file could not be read.' });
        setReading(null);
        return;
      }
    }
    // A new file replaces everything from the file before it.
    setFile({ name: chosen.name, hash });
    setRead(null);
    setChecked(false);
    setPicked(null);
    setChoosing(true);
    setNewNumber('');
    setDate('');
    setLab('');
    setNumber('');
    setValues(EMPTY_VALUES);
    try {
      const { readReport } = await import('../reading/readReport');
      const found = await readReport(chosen, setReading);
      setDate(found.takenOn ?? '');
      setLab((found.lab ?? '').slice(0, 120));
      setNumber(found.reportNo ?? '');
      setValues({ ...EMPTY_VALUES, ...found.values });
      if (!known && found.patientId) {
        const list = (await api.listPatients(found.patientId, 1, 100)).items as PatientOption[];
        const same = list.find((p) => p.mrn.toUpperCase() === found.patientId);
        // The same number with another birth date is not the same person: then a human must choose.
        if (same && (!found.born || found.born === same.date_of_birth)) {
          setPicked(same);
          setChoosing(false);
        } else if (!same) {
          setNewNumber(found.patientId);
          setChoosing(!(found.born && found.sex));
        }
      }
      setRead(found);
    } catch (err) {
      setErrors({ file: readableError(err, 'This file could not be read. You can type the details.') });
    } finally {
      setOpen(true);
      setReading(null);
    }
  };

  const addPatient = async () => {
    if (!read?.born || !read.sex || !newNumber.trim()) return;
    setAdding(true);
    try {
      const made = (await api.createPatient({
        mrn: newNumber.trim().toUpperCase(), date_of_birth: read.born, sex: read.sex, source: 'EXTERNAL',
      })) as PatientOption;
      setPicked(made);
      setChoosing(false);
      clear('patient');
    } catch (err) {
      setErrors((e) => ({ ...e, patient: readableError(err, 'The patient could not be added.') }));
    } finally {
      setAdding(false);
    }
  };

  const save = async () => {
    const found: Errors = {};
    if (!patient) found.patient = 'Choose the patient on the old report.';
    if (!date) found.date = 'Choose the date when the blood was taken.';
    else if (date > today()) found.date = 'This date is in the future.';
    else if (patient && date < patient.date_of_birth) found.date = 'This date is before the patient was born.';
    if (!lab.trim()) found.lab = 'Type the name of the other lab.';
    if (!number.trim()) found.number = 'Type the number printed on the report.';
    BLOOD_VALUES.forEach((v) => {
      const problem = checkTyped(v, values[v.key], false);
      if (problem) found[v.key] = problem;
    });
    const typed = BLOOD_VALUES.filter((v) => values[v.key].trim());
    if (typed.length === 0) found.values = 'Type at least one blood value.';
    if (read && !checked) found.checked = 'Compare the details with the paper, then tick this box.';
    if (fail(found) || !patient) return;
    setSaving(true);
    try {
      const report = await api.addOutsideReport({
        patient_id: patient.id,
        collected_at: takenAt(date),
        outside_lab_name: lab.trim(),
        outside_report_no: number.trim(),
        document_sha256: file?.hash || null,
        ...Object.fromEntries(typed.map((v) => [v.key, Number(values[v.key])])),
      });
      setSaved(report);
      onSaved?.(report);
    } catch (err) {
      setErrors({ send: readableError(err, 'The old report could not be saved. Please try again.') });
    } finally {
      setSaving(false);
    }
  };

  if (saved) {
    return (
      <Dialog
        title="The old report is saved"
        icon={<FileInput size={22} />}
        onClose={onClose}
        footer={
          <>
            <button type="button" className={`ht-btn${onCheckSample ? '' : ' ht-btn-primary'}`} onClick={onClose}>Done</button>
            {onCheckSample && (
              <button type="button" className="ht-btn ht-btn-primary" onClick={() => onCheckSample(saved.patient_id)}>Check a new sample</button>
            )}
          </>
        }
      >
        <div ref={body} className="wk-form">
          <div className="wk-saved">
            <b>{patient?.mrn}</b>
            {saved.outside_lab_name}, {formatDate(saved.collected_at)}
            <div className="wk-saved-badge"><OutsideBadge status={saved.outside_status} /></div>
          </div>
          {saved.flags.length > 0 && (
            <div className="wk-note" role="status">
              <b>Please look at this again</b>
              <ul>{saved.flags.map((flag) => <li key={flag}>{flag}</li>)}</ul>
            </div>
          )}
          <div>
            <h3 className="wk-step-title" tabIndex={-1} data-step-title>What happens now?</h3>
            <ol className="wk-plain-list">
              <li>Another person calls the other lab, or checks its website or QR code. Then they confirm the report on the case page.</li>
              <li>Until this patient has 3 results from our own lab, new samples are also compared with this report.</li>
              <li>If they do not fit, a person must check. If they fit, the tube is still not cleared. Only our own tests can do that.</li>
            </ol>
          </div>
        </div>
      </Dialog>
    );
  }

  const missing = read
    ? [
        !read.patientId && 'patient number', !read.born && 'date of birth', !read.sex && 'sex', !read.takenOn && 'date the blood was taken',
        !read.lab && 'name of the lab', !read.reportNo && 'report number',
        ...BLOOD_VALUES.map((v) => !read.values[v.key] && v.name.toLowerCase()),
      ].filter((m): m is string => !!m)
    : [];
  const differs = read && patient
    ? [
        read.patientId && read.patientId !== patient.mrn.toUpperCase() && `The report says patient number ${read.patientId}. You chose ${patient.mrn}.`,
        read.born && read.born !== patient.date_of_birth && `The report says born ${formatDate(read.born)}. ${patient.mrn} was born ${formatDate(patient.date_of_birth)}.`,
        read.sex && patient.sex && patient.sex !== 'UNKNOWN' && read.sex !== patient.sex && `The report says ${sexWord(read.sex).toLowerCase()}. ${patient.mrn} is ${sexWord(patient.sex).toLowerCase()}.`,
      ].filter((d): d is string => !!d)
    : [];

  const filePick = (words: string, primary = false) => (
    <label className="wk-filepick">
      <input
        type="file" accept="application/pdf,image/*" className="sr-only" data-field="file" aria-describedby="wk-or-file-help"
        onChange={(e) => { chooseFile(e.target.files?.[0]); e.target.value = ''; }}
      />
      <span className={`ht-btn${primary ? ' ht-btn-primary' : ''}`}><FileUp size={19} aria-hidden="true" /> {words}</span>
    </label>
  );

  return (
    <Dialog
      title="Add an old report"
      label={known ? known.mrn : 'From another lab'}
      icon={<FileInput size={22} />}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="ht-btn" onClick={onClose} disabled={saving}>Cancel</button>
          {open && reading === null && (
            <button type="button" className="ht-btn ht-btn-primary" onClick={save} disabled={saving || adding}>{saving ? 'Saving...' : 'Save the old report'}</button>
          )}
        </>
      }
    >
      <div ref={body} className="wk-form">
        {reading !== null ? (
          <div className="wk-reading" role="status">
            <b>Reading the report...</b>
            <progress max={1} value={reading || undefined} aria-label="Reading the report" />
            <p>This takes a few seconds. A photo takes a little longer than a PDF.</p>
          </div>
        ) : !open ? (
          <div className="wk-upload">
            <h3 className="wk-step-title" tabIndex={-1} data-step-title>Choose the PDF or a photo</h3>
            <p>HemaTrust reads it and fills in everything for you: the patient, the lab, the date and the blood values.</p>
            {filePick('Choose the report', true)}
            <p id="wk-or-file-help" className={errors.file ? 'wk-error' : 'wk-help'} role={errors.file ? 'alert' : undefined}>
              {errors.file ?? 'The file stays on this device. We only save its fingerprint, a short code.'} <InfoButton id="document_fingerprint" />
            </p>
            <button type="button" className="ht-btn" onClick={() => setOpen(true)}>No file? Type it by hand</button>
          </div>
        ) : (
          <>
            {read ? (
              <div className="wk-read">
                <button type="button" onClick={() => setZoom((z) => !z)} aria-expanded={zoom} className={zoom ? 'is-big' : undefined}>
                  <img src={read.picture} alt="The report you chose" />
                  <span>{zoom ? 'Make it smaller' : 'Make it bigger'}</span>
                </button>
                <div>
                  <h3 className="wk-step-title" tabIndex={-1} data-step-title>This is what the report says</h3>
                  <dl className="wk-read-list">
                    <div><dt>Patient number</dt><dd>{read.patientId ?? 'Not found'}</dd></div>
                    <div><dt>Date of birth</dt><dd>{read.born ? formatDate(read.born) : 'Not found'}</dd></div>
                    <div><dt>Sex</dt><dd>{read.sex ? sexWord(read.sex) : 'Not found'}</dd></div>
                    <div><dt>Blood values</dt><dd>{Object.keys(read.values).length} of {BLOOD_VALUES.length} found</dd></div>
                  </dl>
                  {filePick('Choose another file')}
                </div>
              </div>
            ) : (
              <div>
                <h3 className="wk-step-title" tabIndex={-1} data-step-title>Type what is on the paper</h3>
                {errors.file && <p className="wk-error" role="alert">{errors.file}</p>}
                {filePick(file ? 'Choose another file' : 'Choose a file instead')}
              </div>
            )}
            {file && <p id="wk-or-file-help" className="wk-help">{file.name}. {file.hash ? `Fingerprint: ${file.hash.slice(0, 16)}...` : 'No fingerprint: this page is not secure (https).'} <InfoButton id="document_fingerprint" /></p>}
            {read && missing.length > 0 && (
              <p className="wk-note" role="status"><b>Not found on the report:</b> {missing.join(', ')}. If the paper shows it, please type it.</p>
            )}
            {read && read.warnings.length > 0 && (
              <div className="wk-note" role="status"><b>Please look at this</b><ul>{read.warnings.map((w) => <li key={w}>{w}</li>)}</ul></div>
            )}

            {!known && picked && !choosing && (
              <div className="wk-saved wk-match">
                <p><b>{picked.mrn}</b>{sexWord(picked.sex)}, born {formatDate(picked.date_of_birth)}</p>
                <button type="button" className="ht-btn" onClick={() => setChoosing(true)}>Another patient</button>
              </div>
            )}
            {!known && !picked && newNumber && read?.born && read.sex && (
              <div className="wk-ask wk-newcomer">
                <h3>This patient is not in the list yet</h3>
                <p>{sexWord(read.sex)}, born {formatDate(read.born)}. Check the number: it cannot be changed after saving.</p>
                <div className="wk-field">
                  <label htmlFor="wk-or-new">Patient number</label>
                  <input
                    id="wk-or-new" data-field={choosing ? undefined : 'patient'} className="ht-input" maxLength={50} autoComplete="off" autoCapitalize="characters" value={newNumber}
                    onChange={(e) => { setNewNumber(e.target.value); clear('patient'); }}
                  />
                </div>
                <div className="wk-newcomer-act">
                  <button type="button" className="ht-btn ht-btn-primary" onClick={addPatient} disabled={adding || !newNumber.trim()}><UserPlus size={19} aria-hidden="true" /> {adding ? 'Adding...' : 'Add this patient'}</button>
                  {!choosing && <button type="button" className="ht-btn" onClick={() => setChoosing(true)}>Choose from the list</button>}
                </div>
                {errors.patient && !choosing && <p className="wk-error" role="alert">{errors.patient}</p>}
              </div>
            )}
            {!known && choosing && (
              <PatientPicker
                legend="Whose report is it?" value={picked} error={errors.patient}
                onPick={(p) => { setPicked(p); clear('patient'); }}
              />
            )}
            {differs.length > 0 && (
              <div className="wk-note wk-differs" role="alert">
                <b>Is this the right patient?</b>
                <ul>{differs.map((d) => <li key={d}>{d}</li>)}</ul>
              </div>
            )}
            <div className="wk-field">
              <div className="wk-field-top"><label htmlFor="wk-or-date">When was the blood taken?</label><InfoButton id="outside_date" /></div>
              <input
                id="wk-or-date" data-field="date" type="date" className="ht-input" max={today()} min={patient?.date_of_birth} value={date}
                onChange={(e) => { setDate(e.target.value); clear('date'); }} aria-invalid={!!errors.date} aria-describedby="wk-or-date-help"
              />
              <p id="wk-or-date-help" className={errors.date ? 'wk-error' : 'wk-help'}>{errors.date ?? 'Not the date when the paper was printed.'}</p>
            </div>
            <div className="wk-field">
              <div className="wk-field-top"><label htmlFor="wk-or-lab">Name of the other lab</label><InfoButton id="outside_lab" /></div>
              <input
                id="wk-or-lab" data-field="lab" className="ht-input" maxLength={120} autoComplete="off" autoCapitalize="words" enterKeyHint="next" value={lab}
                onChange={(e) => { setLab(e.target.value); clear('lab'); }} aria-invalid={!!errors.lab} aria-describedby={errors.lab ? 'wk-or-lab-help' : undefined}
              />
              {errors.lab && <p id="wk-or-lab-help" className="wk-error">{errors.lab}</p>}
            </div>
            <div className="wk-field">
              <div className="wk-field-top"><label htmlFor="wk-or-number">Report number</label><InfoButton id="outside_report_no" /></div>
              <input
                id="wk-or-number" data-field="number" className="ht-input" maxLength={120} autoComplete="off" autoCapitalize="characters" enterKeyHint="next" value={number}
                onChange={(e) => { setNumber(e.target.value); clear('number'); }} aria-invalid={!!errors.number} aria-describedby="wk-or-number-help"
              />
              <p id="wk-or-number-help" className={errors.number ? 'wk-error' : 'wk-help'}>
                {errors.number ?? 'Printed on the paper, also called lab number or accession number.'}
              </p>
            </div>
            <div>
              <h3 className="wk-step-title">Blood values</h3>
              <p className="wk-step-lead">Leave a field empty when the paper does not show it. Check the units.</p>
            </div>
            <ValueFields
              values={values} errors={errors}
              onChange={(key, text) => { setValues((v) => ({ ...v, [key]: text })); setErrors((e) => ({ ...e, [key]: undefined, values: undefined })); }}
              onLeave={(v) => setErrors((e) => ({ ...e, [v.key]: checkTyped(v, values[v.key], false) }))}
            />
            {errors.values && <p className="wk-error" role="alert">{errors.values}</p>}
            <p className="wk-note">
              An old report can raise a warning. It can never clear a tube. <InfoButton id="outside_report" />
            </p>
            {read && (
              <div>
                <label className="wk-tick">
                  <input type="checkbox" data-field="checked" checked={checked} onChange={(e) => { setChecked(e.target.checked); clear('checked'); }} aria-invalid={!!errors.checked} aria-describedby="wk-or-checked" />
                  <span>I compared these details with the paper</span>
                </label>
                <p id="wk-or-checked" className={errors.checked ? 'wk-error' : 'wk-help'}>{errors.checked ?? (read.how === 'photo' ? 'The letters were read from a picture, so a digit can be wrong.' : 'A computer read the file, so please check it.')}</p>
              </div>
            )}
            {errors.send && <p className="wk-error" role="alert">{errors.send}</p>}
          </>
        )}
      </div>
    </Dialog>
  );
};
