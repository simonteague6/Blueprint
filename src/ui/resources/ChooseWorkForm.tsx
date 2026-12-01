import { useId, useState, type FormEvent } from 'react';
import { COMMITMENT_TYPES, type CommitmentType } from '../../operations/types.js';
import { messageOf } from '../message.js';
import type { WorkFields } from './resources.js';

const TYPE_LABELS: Record<CommitmentType, string> = {
  university_course: 'University course',
  course: 'Course',
  certification: 'Certification',
  reading: 'Reading',
  video: 'Video',
  practice: 'Practice',
  project: 'Project',
};

export interface ChooseWorkFormProps {
  resourceLabel: string;
  /** Resolves to a refusal message, or undefined once the write is saved. */
  onSave(fields: WorkFields): Promise<string | undefined>;
  onCancel(): void;
}

export function ChooseWorkForm({ resourceLabel, onSave, onCancel }: ChooseWorkFormProps) {
  const [title, setTitle] = useState('');
  const [type, setType] = useState<CommitmentType>('course');
  const [refusal, setRefusal] = useState<string>();
  const [busy, setBusy] = useState(false);
  const prefix = useId();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;

    setRefusal(undefined);
    setBusy(true);
    try {
      const message = await onSave({ title: title.trim(), type });
      if (message !== undefined) setRefusal(message);
    } catch (cause) {
      setRefusal(messageOf(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="resource-form resource-work-form"
      onSubmit={submit}
      noValidate
      aria-labelledby={`${prefix}-heading`}
    >
      <h2 className="resource-form-title" id={`${prefix}-heading`}>
        Make this a commitment
      </h2>
      <p className="resource-work-main">Main resource: {resourceLabel}</p>

      <div className="resource-field">
        <div className="resource-field-head">
          <label htmlFor={`${prefix}-title`}>Title</label>
        </div>
        <input
          id={`${prefix}-title`}
          name="title"
          value={title}
          maxLength={140}
          onChange={(event) => setTitle(event.target.value)}
        />
      </div>

      <div className="resource-field">
        <div className="resource-field-head">
          <label htmlFor={`${prefix}-type`}>Type</label>
        </div>
        <select
          id={`${prefix}-type`}
          name="type"
          value={type}
          onChange={(event) => setType(event.target.value as CommitmentType)}
        >
          {COMMITMENT_TYPES.map((value) => (
            <option key={value} value={value}>
              {TYPE_LABELS[value]}
            </option>
          ))}
        </select>
      </div>

      {refusal === undefined ? null : (
        <p className="resource-error" role="alert">
          {refusal}
        </p>
      )}

      <div className="resource-form-actions">
        <button type="submit" className="resource-save" disabled={busy}>
          Save
        </button>
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
