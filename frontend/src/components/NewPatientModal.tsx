import React, { useRef, useState } from 'react';
import { FileInput, UserPlus } from 'lucide-react';
import { api } from '../services/api';
import type { NewPatientFormData, PatientOption } from '../types';
import { formatDate, readableError, sexWord } from '../utils/bloodValues';
import { Dialog } from './Dialog';
import { InfoButton } from './InfoButton';
import '../styles/workspace/forms.css';
import '../styles/workspace/reading.css';

interface NewPatientModalProps {
  onClose: () => void;
  onPatientCreated: (patient: PatientOption, next?: 'sample' | 'old-report') => void;
}

const today = () => new Date().toISOString().slice(0, 10);

export const NewPatientModal: React.FC<NewPatientModalProps> = ({ onClose, onPatientCreated }) => {
  const [hasNumber, setHasNumber] = useState(false);
  const [mrn, setMrn] = useState('');
  const [born, setBorn] = useState('');
  const [sex, setSex] = useState<NewPatientFormData['sex'] | null>(null);
  const [source, setSource] = useState<NewPatientFormData['source']>('LOCAL');
  const [errors, setErrors] = useState<{ mrn?: string; born?: string; sex?: string; send?: string }>({});
  const [saving, setSaving] = useState(false);
  const [created, setCreated] = useState<PatientOption | null>(null);
  const form = useRef<HTMLFormElement>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const next: typeof errors = {};
    if (hasNumber && !mrn.trim()) next.mrn = 'Type the number on the wristband.';
    if (!born) next.born = 'Choose the date of birth.';
    else if (born > today()) next.born = 'This date is in the future.';
    if (!sex) next.sex = 'Choose one. Blood values differ between men and women.';
    setErrors(next);
    const first = Object.keys(next)[0];
    if (first) {
      form.current?.querySelector<HTMLElement>(`[data-field="${first}"]`)?.focus();
      return;
    }
    setSaving(true);
    try {
      const patient = await api.createPatient({ ...(hasNumber && { mrn: mrn.trim().toUpperCase() }), date_of_birth: born, sex: sex!, source });
      setCreated(patient);
      onPatientCreated(patient);
    } catch (err) {
      setErrors({ send: readableError(err, 'The patient could not be saved. Is this number already in use?') });
    } finally {
      setSaving(false);
    }
  };

  if (created) {
    return (
      <Dialog
        title="The patient is saved"
        icon={<UserPlus size={22} />}
        size="sm"
        onClose={onClose}
        footer={
          <>
            <button type="button" className="ht-btn" onClick={onClose}>Close</button>
            <button type="button" className="ht-btn ht-btn-primary" onClick={() => onPatientCreated(created, 'sample')}>Check their first sample</button>
          </>
        }
      >
        <p className="wk-saved"><b>{created.mrn}</b>{sexWord(created.sex)}, born {formatDate(created.date_of_birth)}</p>
        <p>This is the patient number. Only this patient has it, and it never changes. Write it on every tube.</p>
        <div className="wk-ask">
          <h3>Does this patient have an old report from another lab? <InfoButton id="outside_report" /></h3>
          <p>Add it before the first sample. Then HemaTrust already has something to compare with. It can raise a warning, but it can never clear a tube.</p>
          <button type="button" className="ht-btn" onClick={() => onPatientCreated(created, 'old-report')}><FileInput size={19} aria-hidden="true" /> Add an old report</button>
        </div>
        <p>No old report? Then the first sample starts this patient’s history.</p>
      </Dialog>
    );
  }

  return (
    <Dialog
      title="Add a patient"
      icon={<UserPlus size={22} />}
      size="sm"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="ht-btn" onClick={onClose} disabled={saving}>Cancel</button>
          <button type="submit" form="wk-patient" className="ht-btn ht-btn-primary" disabled={saving}>{saving ? 'Saving...' : 'Save the patient'}</button>
        </>
      }
    >
      <form id="wk-patient" ref={form} className="wk-form" onSubmit={submit} noValidate>
        <div className="wk-field">
          <div className="wk-field-top">
            {hasNumber ? <label htmlFor="wk-mrn">Number on the wristband</label> : <span className="wk-field-name">Patient number</span>}
            <InfoButton id="mrn" />
          </div>
          {hasNumber ? (
            <input
              id="wk-mrn" data-field="mrn" className="ht-input" value={mrn} maxLength={50} autoComplete="off" autoCapitalize="characters" onChange={(e) => setMrn(e.target.value)}
              aria-invalid={!!errors.mrn} aria-describedby="wk-mrn-help"
            />
          ) : (
            <p className="wk-note">You get it when you save. Each patient has their own number, and it never changes.</p>
          )}
          {hasNumber && <p id="wk-mrn-help" className={errors.mrn ? 'wk-error' : 'wk-help'}>{errors.mrn ?? 'Check it twice. It cannot be changed after saving. Never type a name.'}</p>}
          <label className="wk-tick">
            <input type="checkbox" checked={hasNumber} onChange={(e) => { setHasNumber(e.target.checked); setErrors((c) => ({ ...c, mrn: undefined })); }} />
            <span>The patient already has a number on the wristband</span>
          </label>
        </div>
        <div className="wk-field">
          <label htmlFor="wk-born">Date of birth</label>
          <input
            id="wk-born" data-field="born" type="date" className="ht-input" value={born} max={today()} onChange={(e) => setBorn(e.target.value)}
            aria-invalid={!!errors.born} aria-describedby={errors.born ? 'wk-born-error' : undefined}
          />
          {errors.born && <p id="wk-born-error" className="wk-error">{errors.born}</p>}
        </div>
        <fieldset className="wk-segments" aria-describedby={errors.sex ? 'wk-sex-error' : undefined}>
          <legend>Sex</legend>
          {(['FEMALE', 'MALE', 'UNKNOWN'] as const).map((s, i) => (
            <label key={s}>
              <input type="radio" name="sex" data-field={i === 0 ? 'sex' : undefined} checked={sex === s} onChange={() => setSex(s)} />
              <span>{s === 'UNKNOWN' ? 'Not known' : sexWord(s)}</span>
            </label>
          ))}
          {errors.sex && <p id="wk-sex-error" className="wk-error">{errors.sex}</p>}
        </fieldset>
        <div className="wk-field">
          <label htmlFor="wk-from">Where does the patient come from?</label>
          <select id="wk-from" className="ht-input" value={source} onChange={(e) => setSource(e.target.value as NewPatientFormData['source'])}>
            <option value="LOCAL">This hospital</option>
            <option value="TRANSFER">Moved here from another hospital</option>
            <option value="EXTERNAL">An outside clinic</option>
          </select>
        </div>
        {errors.send && <p className="wk-error" role="alert">{errors.send}</p>}
      </form>
    </Dialog>
  );
};
