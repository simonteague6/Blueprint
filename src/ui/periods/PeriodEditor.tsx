import { useId, useState, type FormEvent } from 'react';
import type { PeriodFields } from '../../operations/types.js';
import { messageOf } from '../message.js';
import { useEscape } from '../useEscape.js';
import type { PeriodField, PeriodRefusal } from './periods.js';

export interface PeriodEditorProps {
  initial?: PeriodFields;
  /** Resolves to a refusal, or undefined once the write is saved. */
  onSave(values: PeriodFields): Promise<PeriodRefusal | undefined>;
  onClose(): void;
}

export function PeriodEditor({ initial, onSave, onClose }: PeriodEditorProps) {
  const [values, setValues] = useState<PeriodFields>(() => ({
    name: initial?.name ?? '',
    start_date: initial?.start_date ?? '',
    end_date: initial?.end_date ?? '',
    university: initial?.university ?? false,
  }));
  const [errors, setErrors] = useState<Partial<Record<PeriodField, string>>>({});
  const [refusal, setRefusal] = useState<string>();
  const [busy, setBusy] = useState(false);
  const prefix = useId();
  const creating = initial === undefined;

  useEscape(onClose, !busy);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;

    const next: PeriodFields = { ...values, name: values.name.trim() };
    const nextErrors: Partial<Record<PeriodField, string>> = {};
    if (next.name === '') nextErrors.name = 'Name is required.';
    if (next.start_date === '') nextErrors.start_date = 'Start date is required.';
    if (next.end_date === '') nextErrors.end_date = 'End date is required.';
    setErrors(nextErrors);
    setRefusal(undefined);
    if (Object.keys(nextErrors).length > 0) return;

    setBusy(true);
    try {
      const result = await onSave(next);
      if (result === undefined) return;
      if (result.field === undefined) setRefusal(result.message);
      else setErrors({ [result.field]: result.message });
    } catch (cause) {
      setRefusal(messageOf(cause));
    } finally {
      setBusy(false);
    }
  }

  function fieldError(field: PeriodField) {
    const error = errors[field];
    if (error === undefined) return null;
    const id = `${prefix}-${field}-error`;
    return (
      <p className="period-field-error" id={id}>
        {error}
      </p>
    );
  }

  return (
    <form
      className="period-editor"
      aria-label={creating ? 'New period' : 'Edit period'}
      onSubmit={submit}
      noValidate
    >
      <div className="period-editor-head">
        <h2>{creating ? 'New period' : 'Edit period'}</h2>
        <button type="button" className="period-editor-close" aria-label="Close" onClick={onClose}>
          ×
        </button>
      </div>

      <div className="period-field">
        <label htmlFor={`${prefix}-name`}>Name</label>
        <input
          id={`${prefix}-name`}
          name="name"
          value={values.name}
          maxLength={100}
          aria-invalid={errors.name === undefined ? undefined : true}
          aria-describedby={errors.name === undefined ? undefined : `${prefix}-name-error`}
          onChange={(event) => setValues({ ...values, name: event.target.value })}
        />
        {fieldError('name')}
      </div>

      <div className="period-dates-row">
        <div className="period-field">
          <label htmlFor={`${prefix}-start-date`}>Start date</label>
          <input
            id={`${prefix}-start-date`}
            name="start_date"
            type="date"
            value={values.start_date}
            aria-invalid={errors.start_date === undefined ? undefined : true}
            aria-describedby={
              errors.start_date === undefined ? undefined : `${prefix}-start_date-error`
            }
            onChange={(event) => setValues({ ...values, start_date: event.target.value })}
          />
          {fieldError('start_date')}
        </div>

        <div className="period-field">
          <label htmlFor={`${prefix}-end-date`}>End date</label>
          <input
            id={`${prefix}-end-date`}
            name="end_date"
            type="date"
            value={values.end_date}
            aria-invalid={errors.end_date === undefined ? undefined : true}
            aria-describedby={
              errors.end_date === undefined ? undefined : `${prefix}-end_date-error`
            }
            onChange={(event) => setValues({ ...values, end_date: event.target.value })}
          />
          {fieldError('end_date')}
        </div>
      </div>

      <label className="period-check">
        <input
          type="checkbox"
          checked={values.university}
          onChange={(event) => setValues({ ...values, university: event.target.checked })}
        />
        University period
      </label>

      {refusal === undefined ? null : (
        <p className="period-error" role="alert">
          {refusal}
        </p>
      )}

      <div className="period-actions">
        <button type="submit" className="period-save" disabled={busy}>
          Save
        </button>
        <button type="button" onClick={onClose}>
          Cancel
        </button>
      </div>
    </form>
  );
}
