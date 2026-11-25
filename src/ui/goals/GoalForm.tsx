import { useId, useState, type FormEvent } from 'react';
import type { GoalFields } from '../../operations/types.js';

const FIELDS: ReadonlyArray<{ key: keyof GoalFields; label: string; max: number }> = [
  { key: 'title', label: 'Title', max: 140 },
  { key: 'specific', label: 'Specific outcome', max: 280 },
  { key: 'measurable', label: 'Measurable success', max: 280 },
  { key: 'achievable', label: 'Achievable scope', max: 280 },
  { key: 'relevant', label: 'Relevance', max: 280 },
  { key: 'target_timeframe', label: 'Target timeframe', max: 280 },
];

const EMPTY_FIELDS: GoalFields = {
  title: '',
  specific: '',
  measurable: '',
  achievable: '',
  relevant: '',
  target_timeframe: '',
};

export interface GoalFormProps {
  initial?: GoalFields;
  /** Resolves to a refusal message, or undefined once the write is saved. */
  onSave(values: GoalFields): Promise<string | undefined>;
  onCancel(): void;
}

export function GoalForm({ initial, onSave, onCancel }: GoalFormProps) {
  const [values, setValues] = useState<GoalFields>(() =>
    initial === undefined ? EMPTY_FIELDS : { ...initial },
  );
  const [errors, setErrors] = useState<Partial<Record<keyof GoalFields, string>>>({});
  const [refusal, setRefusal] = useState<string>();
  const [busy, setBusy] = useState(false);
  const prefix = useId();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;

    const trimmed: GoalFields = {
      title: values.title.trim(),
      specific: values.specific.trim(),
      measurable: values.measurable.trim(),
      achievable: values.achievable.trim(),
      relevant: values.relevant.trim(),
      target_timeframe: values.target_timeframe.trim(),
    };
    const nextErrors: Partial<Record<keyof GoalFields, string>> = {};
    for (const { key, label } of FIELDS) {
      if (trimmed[key] === '') nextErrors[key] = `${label} is required.`;
    }
    setErrors(nextErrors);
    setRefusal(undefined);
    if (Object.keys(nextErrors).length > 0) return;

    setBusy(true);
    try {
      const message = await onSave(trimmed);
      if (message !== undefined) setRefusal(message);
    } catch (cause) {
      setRefusal(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="goal-form" onSubmit={submit} noValidate>
      {FIELDS.map(({ key, label, max }) => {
        const id = `${prefix}-${key}`;
        const error = errors[key];
        const length = values[key].length;
        return (
          <div className="goal-field" key={key}>
            <div className="goal-field-head">
              <label htmlFor={id}>{label}</label>
              <span className="goal-bound">{max}</span>
              {length >= max - 20 ? (
                <span className="goal-counter">
                  {length}/{max}
                </span>
              ) : null}
            </div>
            <input
              id={id}
              name={key}
              value={values[key]}
              maxLength={max}
              aria-invalid={error === undefined ? undefined : true}
              aria-describedby={error === undefined ? undefined : `${id}-error`}
              onChange={(event) => setValues({ ...values, [key]: event.target.value })}
            />
            {error === undefined ? null : (
              <p className="goal-field-error" id={`${id}-error`}>
                {error}
              </p>
            )}
          </div>
        );
      })}

      {refusal === undefined ? null : (
        <p className="goal-error" role="alert">
          {refusal}
        </p>
      )}

      <div className="goal-form-actions">
        <button type="submit" className="goal-save" disabled={busy}>
          Save
        </button>
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
