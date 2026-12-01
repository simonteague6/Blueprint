import { useId, useState, type FormEvent } from 'react';
import {
  EVALUATION_SECTION_MAX,
  RESOURCE_TITLE_MAX,
  RESOURCE_URL_MAX,
} from '../../operations/limits.js';
import type { ResourceEvaluation } from '../../operations/types.js';
import { localToday } from '../../shared/today.js';
import { messageOf } from '../message.js';

const SECTIONS = [
  ['verdict', 'Verdict'],
  ['prerequisites', 'Prerequisites'],
  ['overlap', 'Overlap'],
  ['cost_time', 'Cost/time'],
  ['not_inspected', 'Not inspected'],
] as const;

type SectionKey = (typeof SECTIONS)[number][0];

interface Draft {
  review_date: string;
  verdict: string;
  prerequisites: string;
  overlap: string;
  cost_time: string;
  not_inspected: string;
  revisit: string;
  inspected: Array<{ label: string; url: string }>;
}

export interface EvaluationFormProps {
  initial?: ResourceEvaluation;
  /** Resolves to a refusal message, or undefined once the write is saved. */
  onSave(evaluation: ResourceEvaluation): Promise<string | undefined>;
  onCancel(): void;
}

export function EvaluationForm({ initial, onSave, onCancel }: EvaluationFormProps) {
  const [values, setValues] = useState<Draft>(() => ({
    review_date: initial?.review_date ?? localToday(),
    verdict: initial?.verdict ?? '',
    prerequisites: initial?.prerequisites ?? '',
    overlap: initial?.overlap ?? '',
    cost_time: initial?.cost_time ?? '',
    not_inspected: initial?.not_inspected ?? '',
    revisit: initial?.revisit ?? '',
    inspected: initial?.inspected.map((pair) => ({ ...pair })) ?? [],
  }));
  const [refusal, setRefusal] = useState<string>();
  const [busy, setBusy] = useState(false);
  const prefix = useId();

  function setSection(key: SectionKey | 'review_date' | 'revisit', value: string) {
    setValues({ ...values, [key]: value });
  }

  function setInspected(index: number, field: 'label' | 'url', value: string) {
    const inspected = values.inspected.map((pair, position) =>
      position === index ? { ...pair, [field]: value } : pair,
    );
    setValues({ ...values, inspected });
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;

    setRefusal(undefined);
    setBusy(true);
    try {
      const message = await onSave({
        review_date: values.review_date,
        verdict: values.verdict.trim(),
        prerequisites: values.prerequisites.trim(),
        overlap: values.overlap.trim(),
        cost_time: values.cost_time.trim(),
        inspected: values.inspected
          .filter((pair) => pair.label.trim() !== '' || pair.url.trim() !== '')
          .map((pair) => ({ label: pair.label.trim(), url: pair.url.trim() })),
        not_inspected: values.not_inspected.trim(),
        revisit: values.revisit.trim() === '' ? null : values.revisit.trim(),
      });
      if (message !== undefined) setRefusal(message);
    } catch (cause) {
      setRefusal(messageOf(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="resource-form resource-eval-form"
      onSubmit={submit}
      noValidate
      aria-labelledby={`${prefix}-heading`}
    >
      <h2 className="resource-form-title" id={`${prefix}-heading`}>
        {initial === undefined ? 'Add evaluation' : 'Edit evaluation'}
      </h2>
      <div className="resource-field">
        <div className="resource-field-head">
          <label htmlFor={`${prefix}-review-date`}>Review date</label>
        </div>
        <input
          id={`${prefix}-review-date`}
          name="review_date"
          type="date"
          value={values.review_date}
          onChange={(event) => setSection('review_date', event.target.value)}
        />
      </div>

      {SECTIONS.map(([key, label]) => {
        const id = `${prefix}-${key}`;
        const length = values[key].length;
        return (
          <div className="resource-field" key={key}>
            <div className="resource-field-head">
              <label htmlFor={id}>{label}</label>
              {length >= EVALUATION_SECTION_MAX - 20 ? (
                <span className="resource-counter">
                  {length}/{EVALUATION_SECTION_MAX}
                </span>
              ) : null}
            </div>
            <input
              id={id}
              name={key}
              value={values[key]}
              maxLength={EVALUATION_SECTION_MAX}
              onChange={(event) => setSection(key, event.target.value)}
            />
          </div>
        );
      })}

      <fieldset className="resource-inspected-form">
        <legend>Inspected</legend>
        {values.inspected.map((pair, index) => (
          <div className="resource-inspected-row" key={index}>
            <input
              aria-label={`Inspected label ${index + 1}`}
              name={`inspected_label_${index + 1}`}
              placeholder="Label"
              value={pair.label}
              maxLength={RESOURCE_TITLE_MAX}
              onChange={(event) => setInspected(index, 'label', event.target.value)}
            />
            <input
              aria-label={`Inspected URL ${index + 1}`}
              name={`inspected_url_${index + 1}`}
              placeholder="URL"
              value={pair.url}
              maxLength={RESOURCE_URL_MAX}
              onChange={(event) => setInspected(index, 'url', event.target.value)}
            />
            <button
              type="button"
              aria-label={`Remove inspected ${index + 1}`}
              onClick={() =>
                setValues({
                  ...values,
                  inspected: values.inspected.filter((_, position) => position !== index),
                })
              }
            >
              Remove
            </button>
          </div>
        ))}
        {values.inspected.length < 5 ? (
          <button
            type="button"
            className="resource-inspected-add"
            onClick={() =>
              setValues({
                ...values,
                inspected: [...values.inspected, { label: '', url: '' }],
              })
            }
          >
            Add inspected
          </button>
        ) : null}
      </fieldset>

      <div className="resource-field">
        <div className="resource-field-head">
          <label htmlFor={`${prefix}-revisit`}>Revisit</label>
          {values.revisit.length >= EVALUATION_SECTION_MAX - 20 ? (
            <span className="resource-counter">
              {values.revisit.length}/{EVALUATION_SECTION_MAX}
            </span>
          ) : null}
        </div>
        <input
          id={`${prefix}-revisit`}
          name="revisit"
          value={values.revisit}
          maxLength={EVALUATION_SECTION_MAX}
          onChange={(event) => setSection('revisit', event.target.value)}
        />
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
