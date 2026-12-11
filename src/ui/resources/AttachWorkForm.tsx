import { useId, useState, type FormEvent } from 'react';
import type { CommitmentSummary } from '../../operations/types.js';
import { messageOf } from '../message.js';
import { EditorForm } from '../EditorForm.js';

export interface AttachWorkFormProps {
  commitments: CommitmentSummary[];
  /** Resolves to a refusal message, or undefined once the write is saved. */
  onSave(commitmentId: string, role: 'main' | 'supporting'): Promise<string | undefined>;
  onCancel(): void;
}

export function AttachWorkForm({ commitments, onSave, onCancel }: AttachWorkFormProps) {
  const [commitmentId, setCommitmentId] = useState(commitments[0]?.id ?? '');
  const [role, setRole] = useState<'main' | 'supporting'>('supporting');
  const [refusal, setRefusal] = useState<string>();
  const [busy, setBusy] = useState(false);
  const prefix = useId();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;

    setRefusal(undefined);
    setBusy(true);
    try {
      const message = await onSave(commitmentId, role);
      if (message !== undefined) setRefusal(message);
    } catch (cause) {
      setRefusal(messageOf(cause));
    } finally {
      setBusy(false);
    }
  }

  if (commitments.length === 0) {
    return (
      <div className="resource-work-none" role="status">
        <p>No commitments to add to yet.</p>
        <button type="button" onClick={onCancel}>
          Close
        </button>
      </div>
    );
  }

  return (
    <EditorForm
      title="Add to an existing commitment"
      onSubmit={submit}
      onCancel={onCancel}
      busy={busy}
    >
      <div className="editor-field">
        <div className="resource-field-head">
          <label htmlFor={`${prefix}-commitment`}>Commitment</label>
        </div>
        <select
          id={`${prefix}-commitment`}
          name="commitment"
          value={commitmentId}
          onChange={(event) => setCommitmentId(event.target.value)}
        >
          {commitments.map((commitment) => (
            <option key={commitment.id} value={commitment.id}>
              {commitment.title}
            </option>
          ))}
        </select>
      </div>

      <div className="editor-field">
        <div className="resource-field-head">
          <label htmlFor={`${prefix}-role`}>Role</label>
        </div>
        <select
          id={`${prefix}-role`}
          name="role"
          value={role}
          onChange={(event) => setRole(event.target.value as 'main' | 'supporting')}
        >
          <option value="supporting">Supporting</option>
          <option value="main">Main</option>
        </select>
      </div>

      {refusal === undefined ? null : (
        <p className="resource-error" role="alert">
          {refusal}
        </p>
      )}
    </EditorForm>
  );
}
