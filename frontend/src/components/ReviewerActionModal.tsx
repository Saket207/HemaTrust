import React, { useRef, useState } from 'react';
import { Check, Gavel, Siren, Trash2, UsersRound } from 'lucide-react';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useWeb3 } from '../context/Web3Context';
import { readableError } from '../utils/bloodValues';
import { Dialog } from './Dialog';
import type { Tone } from './status';
import '../styles/workspace/forms.css';

type Action = 'APPROVE' | 'REJECT' | 'FLAG_FOR_REVIEW' | 'OVERRIDE';

interface ReviewerActionModalProps {
  verificationId: string;
  patientMrn: string;
  onClose: () => void;
  onSuccess: () => void;
}

const CHOICES: { action: Action; tone: Tone; title: string; text: string; submit: string; example: string; Icon: typeof Check }[] = [
  {
    action: 'APPROVE', tone: 'released', Icon: Check, title: 'It is this patient’s blood', submit: 'Release the result',
    text: 'You found a good explanation. The result is released and joins the patient’s history.',
    example: 'Two units of blood were given two days ago. This explains the change.',
  },
  {
    action: 'REJECT', tone: 'locked', Icon: Trash2, title: 'Wrong blood or a bad sample', submit: 'Reject the sample',
    text: 'The result stays locked and is taken out of the patient’s history. A new sample is needed.',
    example: 'The ward confirmed that two tubes were labelled together. New samples ordered.',
  },
  {
    action: 'FLAG_FOR_REVIEW', tone: 'review', Icon: UsersRound, title: 'Ask a senior colleague', submit: 'Pass it on',
    text: 'You are not sure. The result stays on hold until someone else decides.',
    example: 'No event in the notes, but the ward is sure about the patient. Second look needed.',
  },
  {
    action: 'OVERRIDE', tone: 'review', Icon: Siren, title: 'Release anyway', submit: 'Release anyway',
    text: 'Only for urgent care, when a doctor cannot wait and some doubt remains.',
    example: 'Emergency surgery. The doctor knows about the doubt. New sample already taken.',
  },
];

export const ReviewerActionModal: React.FC<ReviewerActionModalProps> = ({ verificationId, patientMrn, onClose, onSuccess }) => {
  const { role } = useAuth();
  const { account } = useWeb3();
  const [action, setAction] = useState<Action | null>(null);
  const [reason, setReason] = useState('');
  const [sending, setSending] = useState(false);
  const [errors, setErrors] = useState<{ action?: string; reason?: string; send?: string }>({});
  const reasonField = useRef<HTMLTextAreaElement>(null);
  const firstChoice = useRef<HTMLInputElement>(null);

  const chosen = CHOICES.find((c) => c.action === action);

  if (role !== 'PATHOLOGIST' && role !== 'ADMIN') {
    return (
      <Dialog title="You cannot decide on this sample" label={patientMrn} icon={<Gavel size={22} />} size="sm" onClose={onClose}>
        <p>Only a pathologist or the lab director can do this. Please ask one of them to open this case.</p>
      </Dialog>
    );
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const next: typeof errors = {};
    if (!action) next.action = 'Choose one of the four decisions.';
    if (reason.trim().length < 5) next.reason = 'Write a short reason (at least 5 letters).';
    setErrors(next);
    if (next.action) return firstChoice.current?.focus();
    if (next.reason) return reasonField.current?.focus();
    setSending(true);
    try {
      await api.submitReviewerAction(verificationId, action!, reason.trim(), account || undefined);
      onSuccess();
    } catch (err) {
      setErrors({ send: readableError(err, 'The decision could not be saved. Please try again.') });
      setSending(false);
    }
  };

  return (
    <Dialog
      title="Decide on this sample"
      label={patientMrn}
      icon={<Gavel size={22} />}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="ht-btn" onClick={onClose} disabled={sending}>Cancel</button>
          <button type="submit" form="wk-decide" className="ht-btn ht-btn-primary" disabled={sending}>
            {sending ? 'Saving...' : (chosen?.submit ?? 'Save the decision')}
          </button>
        </>
      }
    >
      <form id="wk-decide" className="wk-form" onSubmit={submit} noValidate>
        <fieldset className="wk-choices" aria-describedby={errors.action ? 'wk-decide-action' : undefined}>
          <legend>What did you find?</legend>
          {CHOICES.map((c, i) => (
            <label key={c.action} className={`wk-choice wk-tone-${c.tone}`}>
              <input
                ref={i === 0 ? firstChoice : undefined} type="radio" name="decision" checked={action === c.action}
                onChange={() => { setAction(c.action); setErrors((cur) => ({ ...cur, action: undefined })); }}
              />
              <c.Icon size={22} aria-hidden="true" />
              <span><b>{c.title}</b>{c.text}</span>
            </label>
          ))}
          {errors.action && <p className="wk-error" id="wk-decide-action" role="alert">{errors.action}</p>}
        </fieldset>
        <div className="wk-field">
          <label htmlFor="wk-reason">Why? (needed)</label>
          <textarea
            id="wk-reason" ref={reasonField} className="ht-input" rows={3} value={reason} onChange={(e) => setReason(e.target.value)}
            aria-invalid={!!errors.reason} aria-describedby="wk-reason-help"
          />
          <p id="wk-reason-help" className={errors.reason ? 'wk-error' : 'wk-help'}>
            {errors.reason ?? `Do not write the patient’s name.${chosen ? ` Example: ${chosen.example}` : ''}`}
          </p>
        </div>
        <p className="wk-note">Your decision is written to the audit log with your role and the time. It cannot be removed later.</p>
        {errors.send && <p className="wk-error" role="alert">{errors.send}</p>}
      </form>
    </Dialog>
  );
};
