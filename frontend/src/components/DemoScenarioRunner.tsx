import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, FlaskConical } from 'lucide-react';
import { api } from '../services/api';
import type { DemoRunResult, DemoScenarioMeta } from '../types';
import { readableError } from '../utils/bloodValues';
import { Dialog } from './Dialog';
import { Stamp, StatusBadge, toneOf, type Tone } from './status';
import '../styles/workspace/forms.css';

interface DemoScenarioRunnerProps {
  onClose: () => void;
  onSelectCase: (verificationId: string) => void;
}

/** Plain words for the five example cases. The server only knows them as a, b, c, d and e. */
const STORIES: Record<string, { title: string; text: string; tone: Tone }> = {
  a: { title: 'A normal sample', text: 'A woman with four earlier results. Today’s blood fits all of them.', tone: 'released' },
  b: { title: 'Two tubes were swapped', text: 'The label names one man, but the red cells are a very different size.', tone: 'locked' },
  c: { title: 'A new patient', text: 'The first blood count ever. There is nothing to compare with.', tone: 'first' },
  d: { title: 'After a blood transfusion', text: 'The values jumped, but the transfusion is written down and explains it.', tone: 'released' },
  e: { title: 'A pathologist decides', text: 'A locked sample. A pathologist reads the notes and releases it with a reason.', tone: 'released' },
};

export const DemoScenarioRunner: React.FC<DemoScenarioRunnerProps> = ({ onClose, onSelectCase }) => {
  const [scenarios, setScenarios] = useState<DemoScenarioMeta[] | null>(null);
  const [running, setRunning] = useState<string | null>(null);
  const [result, setResult] = useState<{ id: string; run: DemoRunResult } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const resultBox = useRef<HTMLDivElement>(null);

  useEffect(() => {
    api.listDemoScenarios()
      .then(setScenarios)
      .catch((err) => { setScenarios([]); setError(readableError(err, 'The example cases could not be loaded.')); });
  }, []);

  useEffect(() => {
    resultBox.current?.focus();
    resultBox.current?.scrollIntoView({ block: 'nearest' });
  }, [result]);

  const run = async (id: string) => {
    setRunning(id);
    setError(null);
    setResult(null);
    try {
      setResult({ id, run: await api.runDemoScenario(id) });
    } catch (err) {
      setError(readableError(err, 'This example could not run. Please try again.'));
    } finally {
      setRunning(null);
    }
  };

  const open = (id: string) => {
    onSelectCase(id);
    onClose();
  };

  return (
    <Dialog title="Example cases" label="Five made-up patients" icon={<FlaskConical size={22} />} size="lg" onClose={onClose}>
      <p className="wk-lead">Each one makes a new made-up patient and sends their blood through the real check.</p>
      {scenarios === null && <p role="status">Loading the examples...</p>}
      <ul className="wk-stories">
        {scenarios?.map((s) => {
          const story = STORIES[s.id];
          return (
            <li key={s.id}>
              <div>
                <h3>{story?.title ?? s.title}</h3>
                <p>{story?.text ?? s.description}</p>
              </div>
              <button type="button" className="ht-btn" onClick={() => run(s.id)} disabled={running !== null} aria-label={`Run: ${story?.title ?? s.title}`}>
                {running === s.id ? 'Checking...' : 'Run it'}
              </button>
              {result?.id === s.id && (
                <div className="wk-story-result" ref={resultBox} tabIndex={-1} role="status">
                  <Stamp tone={toneOf(result.run.new_decision ?? result.run.decision)} size="md" />
                  <p>
                    {result.run.patient_mrn}
                    {s.id === 'e' && <> was <StatusBadge tone="locked" />, then a pathologist released it.</>}
                  </p>
                  <button type="button" className="ht-btn ht-btn-primary" onClick={() => open(result.run.verification_id)}>
                    Open the case <ArrowRight size={18} aria-hidden="true" />
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {error && <p className="wk-error" role="alert">{error}</p>}
    </Dialog>
  );
};
