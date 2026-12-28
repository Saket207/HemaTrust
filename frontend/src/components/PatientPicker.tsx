import React, { useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import { api } from '../services/api';
import type { PatientOption } from '../types';
import { IS_DEMO } from '../demo/isDemo';
import { formatDate, readableError, sexWord } from '../utils/bloodValues';
import '../styles/workspace/forms.css';

interface PatientPickerProps {
  legend: string;
  value: PatientOption | null;
  onPick: (patient: PatientOption) => void;
  /** Chosen as soon as the list is here */
  initialPatientId?: string | null;
  error?: string;
  onLoaded?: (patients: PatientOption[]) => void;
}

/** Search a patient by number and choose one. */
export const PatientPicker: React.FC<PatientPickerProps> = ({ legend, value, onPick, initialPatientId, error, onLoaded }) => {
  const [patients, setPatients] = useState<PatientOption[] | null>(null);
  const [search, setSearch] = useState('');
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    const timer = setTimeout(() => {
      api.listPatients(search.trim() || undefined, 1, 100)
        .then((res) => {
          if (!current) return;
          const list = res.items as PatientOption[];
          setPatients(list);
          setLoadError(null);
          onLoaded?.(list);
          const wanted = !value && initialPatientId ? list.find((p) => p.id === initialPatientId) : undefined;
          if (wanted) onPick(wanted);
        })
        .catch((err) => current && setLoadError(readableError(err, 'The patients could not be loaded.')));
    }, search ? 250 : 0);
    return () => { current = false; clearTimeout(timer); };
    // Only a new search loads the list again, not a new choice.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, initialPatientId]);

  const problem = error ?? loadError;
  return (
    <fieldset className="wk-people">
      <legend tabIndex={-1} data-step-title>{legend}</legend>
      <div className="wk-search">
        <label className="sr-only" htmlFor="wk-find">Search by patient number</label>
        <Search size={19} aria-hidden="true" />
        <input
          id="wk-find" className="ht-input" type="search" enterKeyHint="search" autoCapitalize="characters" autoComplete="off"
          placeholder="Search patient number" value={search} onChange={(e) => setSearch(e.target.value)}
        />
      </div>
      <div className="wk-people-list">
        {patients === null && !loadError && <p role="status">Loading the patients...</p>}
        {patients?.length === 0 && <p>No patient found. Check the number, or close this window and add the patient first.</p>}
        {patients?.map((p, i) => (
          <label key={p.id}>
            <input type="radio" name="patient" data-field={i === 0 ? 'patient' : undefined} checked={value?.id === p.id} onChange={() => onPick(p)} />
            <span><b>{p.mrn}</b>{sexWord(p.sex)}, born {formatDate(p.date_of_birth)}{p.is_demo && !IS_DEMO && ' (made-up)'}</span>
          </label>
        ))}
      </div>
      {problem && <p className="wk-error" role="alert">{problem}</p>}
    </fieldset>
  );
};
