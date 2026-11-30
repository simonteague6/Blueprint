import { useId, useState, useEffect, type FormEvent } from 'react';
import {
  COMMITMENT_TYPES,
  COMMITMENT_WORKLOADS,
  type CommitmentItem,
  type CommitmentType,
  type CommitmentWorkload,
  type PeriodSummary,
} from '../../operations/types.js';
import { COMMITMENT_TYPE_LABELS, COMMITMENT_WORKLOAD_LABELS } from '../labels.js';
import { messageOf } from '../message.js';

/** The form's values after local validation, ready for one write. */
export interface CommitmentValues {
  title: string;
  type: CommitmentType;
  workload: CommitmentWorkload | null;
  course_code: string | null;
  credits: number | null;
  period_ids: string[];
}

type Field = 'title' | 'type' | 'course_code' | 'credits';

interface Draft {
  title: string;
  type: CommitmentType | '';
  workload: CommitmentWorkload | '';
  course_code: string;
  credits: string;
  period_ids: string[];
}

/** Hundredths in storage, human credits in the field. */
export function formatCredits(cents: number): string {
  const whole = Math.trunc(cents / 100);
  const fraction = String(cents % 100)
    .padStart(2, '0')
    .replace(/0$/, '');
  return fraction === '' ? String(whole) : `${whole}.${fraction}`;
}

/** Null for a blank field, undefined for an invalid one, hundredths for a valid one. */
export function parseCredits(text: string): number | null | undefined {
  const trimmed = text.trim();
  if (trimmed === '') return null;
  const match = /^(\d{1,2})(?:\.(\d{1,2}))?$/.exec(trimmed);
  if (match === null) return undefined;
  const cents = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
  if (cents > 9900) return undefined;
  return cents;
}

export interface CommitmentFormProps {
  initial?: CommitmentItem;
  periods: PeriodSummary[];
  /** Resolves to a refusal message, or undefined once the write is saved. */
  onSave(values: CommitmentValues): Promise<string | undefined>;
  onClose(): void;
}

export function CommitmentForm({ initial, periods, onSave, onClose }: CommitmentFormProps) {
  const creating = initial === undefined;
  const [values, setValues] = useState<Draft>(() => ({
    title: initial?.title ?? '',
    type: initial?.type ?? '',
    workload: initial?.workload ?? '',
    course_code: initial?.course_code ?? '',
    credits: initial?.credits == null ? '' : formatCredits(initial.credits),
    period_ids: initial?.periods.map((period) => period.id) ?? [],
  }));
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [refusal, setRefusal] = useState<string>();
  const [busy, setBusy] = useState(false);
  const prefix = useId();

  const university = values.type === 'university_course';

  // Escape discards from anywhere in the open form, including the state buttons.
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape' && !busy) onClose();
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;

    const title = values.title.trim();
    const code = values.course_code.trim();
    const credits = parseCredits(values.credits);
    const nextErrors: Partial<Record<Field, string>> = {};
    if (creating) {
      if (title === '') nextErrors.title = 'Title is required.';
      else if (title.length > 140) nextErrors.title = 'Title must be at most 140 characters.';
      if (values.type === '') nextErrors.type = 'Type is required.';
    }
    if (university) {
      if (code.length > 16) nextErrors.course_code = 'Course code must be at most 16 characters.';
      if (credits === undefined) {
        nextErrors.credits = 'Credits must be from 0 to 99 with up to two decimals.';
      }
    }
    setErrors(nextErrors);
    setRefusal(undefined);
    if (Object.keys(nextErrors).length > 0) return;

    setBusy(true);
    try {
      const message = await onSave({
        title,
        type: values.type as CommitmentType,
        workload: values.workload === '' ? null : values.workload,
        course_code: university && code !== '' ? code : null,
        credits: university && credits !== undefined ? credits : null,
        period_ids: values.period_ids,
      });
      if (message === undefined) onClose();
      else setRefusal(message);
    } catch (cause) {
      setRefusal(messageOf(cause));
    } finally {
      setBusy(false);
    }
  }

  function fieldError(field: Field) {
    const error = errors[field];
    if (error === undefined) return null;
    return (
      <p className="commitment-field-error" id={`${prefix}-${field}-error`}>
        {error}
      </p>
    );
  }

  function togglePeriod(id: string, checked: boolean) {
    setValues({
      ...values,
      period_ids: checked
        ? [...values.period_ids, id]
        : values.period_ids.filter((periodId) => periodId !== id),
    });
  }

  return (
    <form
      className="commitment-form"
      aria-label={creating ? 'New commitment' : 'Edit commitment'}
      noValidate
      onSubmit={submit}
    >
      <div className="commitment-form-head">
        <h3>{creating ? 'New commitment' : 'Edit commitment'}</h3>
        <button
          type="button"
          className="commitment-form-close"
          aria-label="Close"
          onClick={onClose}
        >
          ×
        </button>
      </div>

      {creating ? (
        <>
          <div className="commitment-field">
            <label htmlFor={`${prefix}-title`}>Title</label>
            <input
              id={`${prefix}-title`}
              name="title"
              value={values.title}
              maxLength={140}
              aria-invalid={errors.title === undefined ? undefined : true}
              aria-describedby={errors.title === undefined ? undefined : `${prefix}-title-error`}
              onChange={(event) => setValues({ ...values, title: event.target.value })}
            />
            {fieldError('title')}
          </div>

          <div className="commitment-field">
            <label htmlFor={`${prefix}-type`}>Type</label>
            <select
              id={`${prefix}-type`}
              name="type"
              value={values.type}
              aria-invalid={errors.type === undefined ? undefined : true}
              aria-describedby={errors.type === undefined ? undefined : `${prefix}-type-error`}
              onChange={(event) =>
                setValues({
                  ...values,
                  type: event.target.value === '' ? '' : (event.target.value as CommitmentType),
                })
              }
            >
              <option value="">Choose a type</option>
              {COMMITMENT_TYPES.map((type) => (
                <option key={type} value={type}>
                  {COMMITMENT_TYPE_LABELS[type]}
                </option>
              ))}
            </select>
            {fieldError('type')}
          </div>
        </>
      ) : null}

      {university ? (
        <div className="commitment-course-row">
          <div className="commitment-field">
            <label htmlFor={`${prefix}-course-code`}>Course code</label>
            <input
              id={`${prefix}-course-code`}
              name="course_code"
              value={values.course_code}
              maxLength={16}
              aria-invalid={errors.course_code === undefined ? undefined : true}
              aria-describedby={
                errors.course_code === undefined ? undefined : `${prefix}-course_code-error`
              }
              onChange={(event) => setValues({ ...values, course_code: event.target.value })}
            />
            {fieldError('course_code')}
          </div>

          <div className="commitment-field">
            <label htmlFor={`${prefix}-credits`}>Credits</label>
            <input
              id={`${prefix}-credits`}
              name="credits"
              inputMode="decimal"
              value={values.credits}
              aria-invalid={errors.credits === undefined ? undefined : true}
              aria-describedby={
                errors.credits === undefined ? undefined : `${prefix}-credits-error`
              }
              onChange={(event) => setValues({ ...values, credits: event.target.value })}
            />
            {fieldError('credits')}
          </div>
        </div>
      ) : null}

      <div className="commitment-field">
        <label htmlFor={`${prefix}-workload`}>Workload</label>
        <select
          id={`${prefix}-workload`}
          name="workload"
          value={values.workload}
          onChange={(event) =>
            setValues({
              ...values,
              workload: event.target.value === '' ? '' : (event.target.value as CommitmentWorkload),
            })
          }
        >
          <option value="">Not recorded</option>
          {COMMITMENT_WORKLOADS.map((workload) => (
            <option key={workload} value={workload}>
              {COMMITMENT_WORKLOAD_LABELS[workload]}
            </option>
          ))}
        </select>
      </div>

      <fieldset className="commitment-placements-field">
        <legend>Placements</legend>
        {periods.length === 0 ? (
          <p className="commitment-no-periods">No periods yet</p>
        ) : (
          periods.map((period) => (
            <label key={period.id} className="commitment-check">
              <input
                type="checkbox"
                checked={values.period_ids.includes(period.id)}
                onChange={(event) => togglePeriod(period.id, event.target.checked)}
              />
              {period.name}
            </label>
          ))
        )}
      </fieldset>

      {refusal === undefined ? null : (
        <p className="commitment-error" role="alert">
          {refusal}
        </p>
      )}

      <div className="commitment-form-actions">
        <button type="submit" className="commitment-save" disabled={busy}>
          Save
        </button>
        <button type="button" onClick={onClose}>
          Cancel
        </button>
      </div>
    </form>
  );
}
