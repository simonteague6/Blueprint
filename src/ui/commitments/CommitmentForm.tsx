import { useId, useState, type FormEvent } from 'react';
import { EditorForm } from '../EditorForm.js';
import {
  COMMITMENT_TYPES,
  COMMITMENT_WORKLOADS,
  type CommitmentItem,
  type CommitmentType,
  type CommitmentWorkload,
  type GoalSummary,
  type PeriodSummary,
  type ResourceSummary,
} from '../../operations/types.js';
import { COMMITMENT_TYPE_LABELS, COMMITMENT_WORKLOAD_LABELS, resourceLabel } from '../labels.js';
import { messageOf } from '../message.js';
import { formatCredits, parseCredits } from './credits.js';
import './commitments.css';

/** The form's values after local validation, ready for one write. */
export interface CommitmentValues {
  resume_note?: string | null;
  title: string;
  type: CommitmentType;
  workload: CommitmentWorkload | null;
  course_code: string | null;
  credits: number | null;
  period_ids: string[];
  goal_ids: string[];
  main_resource_id: string | null;
  supporting_resource_ids: string[];
}

type Field = 'title' | 'type' | 'course_code' | 'credits';

interface Draft {
  title: string;
  type: CommitmentType | '';
  workload: CommitmentWorkload | '';
  course_code: string;
  credits: string;
  period_ids: string[];
  goal_ids: string[];
  main_resource_id: string;
  supporting_resource_ids: string[];
}

/**
 * A refusal message, `{ stale: true }` when the caller reloaded the record instead,
 * or undefined once the write is saved.
 */
export type CommitmentSaveResult = string | { stale: true } | undefined;

export interface CommitmentFormProps {
  initial?: CommitmentItem;
  periods: PeriodSummary[];
  goals: GoalSummary[];
  resources: ResourceSummary[];
  /** Goals to select when creating; ignored while editing. */
  initialGoalIds?: string[];
  /** Set false when the host surface already shows a close control. */
  showClose?: boolean;
  onSave(values: CommitmentValues): Promise<CommitmentSaveResult>;
  onClose(): void;
}

export function CommitmentForm({
  initial,
  periods,
  goals,
  resources,
  initialGoalIds,
  showClose = true,
  onSave,
  onClose,
}: CommitmentFormProps) {
  const creating = initial === undefined;
  const [values, setValues] = useState<Draft>(() => ({
    title: initial?.title ?? '',
    type: initial?.type ?? '',
    workload: initial?.workload ?? '',
    course_code: initial?.course_code ?? '',
    credits: initial?.credits == null ? '' : formatCredits(initial.credits),
    period_ids: initial?.periods.map((period) => period.id) ?? [],
    goal_ids: initial?.goals.map((goal) => goal.id) ?? initialGoalIds ?? [],
    main_resource_id: initial?.resources.find((resource) => resource.role === 'main')?.id ?? '',
    supporting_resource_ids:
      initial?.resources
        .filter((resource) => resource.role === 'supporting')
        .map((resource) => resource.id) ?? [],
  }));
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [resumeNote, setResumeNote] = useState(initial?.resume_note ?? '');
  const [refusal, setRefusal] = useState<string>();
  const [busy, setBusy] = useState(false);
  const prefix = useId();

  const university = values.type === 'university_course';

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
        nextErrors.credits = 'Credits must be from 0 to 99.00 with up to two decimals.';
      }
    }
    setErrors(nextErrors);
    setRefusal(undefined);
    if (Object.keys(nextErrors).length > 0) return;

    setBusy(true);
    try {
      const message = await onSave({
        title,
        ...(resumeNote === (initial?.resume_note ?? '')
          ? {}
          : { resume_note: resumeNote.trim() || null }),
        type: values.type as CommitmentType,
        workload: values.workload === '' ? null : values.workload,
        course_code: university && code !== '' ? code : null,
        credits: university && credits !== undefined ? credits : null,
        period_ids: values.period_ids,
        goal_ids: values.goal_ids,
        main_resource_id: values.main_resource_id === '' ? null : values.main_resource_id,
        supporting_resource_ids: values.supporting_resource_ids.filter(
          (id) => id !== values.main_resource_id,
        ),
      });
      if (message === undefined) onClose();
      else if (typeof message === 'string') setRefusal(message);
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

  function toggleGoal(id: string, checked: boolean) {
    setValues({
      ...values,
      goal_ids: checked
        ? [...values.goal_ids, id]
        : values.goal_ids.filter((goalId) => goalId !== id),
    });
  }

  function toggleSupportingResource(id: string, checked: boolean) {
    setValues({
      ...values,
      supporting_resource_ids: checked
        ? [...values.supporting_resource_ids, id]
        : values.supporting_resource_ids.filter((resourceId) => resourceId !== id),
    });
  }

  function chooseMainResource(id: string) {
    setValues({
      ...values,
      main_resource_id: id,
      supporting_resource_ids: values.supporting_resource_ids.filter(
        (resourceId) => resourceId !== id,
      ),
    });
  }

  return (
    <EditorForm
      title={creating ? 'New commitment' : 'Edit commitment'}
      embedded={!showClose}
      onCancel={onClose}
      busy={busy}
      onSubmit={submit}
    >
      {creating ? (
        <div className="commitment-course-row">
          <div className="editor-field">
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

          <div className="editor-field">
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
        </div>
      ) : null}

      {university ? (
        <div className="commitment-course-row">
          <div className="editor-field">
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

          <div className="editor-field">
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

      <div className="editor-field">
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

      <div className="editor-field">
        <label htmlFor={`${prefix}-resume`}>Resume note</label>
        <textarea
          id={`${prefix}-resume`}
          value={resumeNote}
          rows={2}
          maxLength={280}
          placeholder="Where did you leave off?"
          onChange={(event) => setResumeNote(event.target.value)}
        />
      </div>

      <div className="commitment-course-row">
        <fieldset className="commitment-placements-field">
          <legend>Goals</legend>
          <div className="commitment-options">
            {goals.length === 0 ? (
              <p className="commitment-no-periods">No goals yet</p>
            ) : (
              goals.map((goal) => (
                <label key={goal.id} className="commitment-check">
                  <input
                    type="checkbox"
                    checked={values.goal_ids.includes(goal.id)}
                    onChange={(event) => toggleGoal(goal.id, event.target.checked)}
                  />
                  {goal.title}
                </label>
              ))
            )}
          </div>
        </fieldset>

        <fieldset className="commitment-placements-field">
          <legend>Placements</legend>
          <div className="commitment-options">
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
          </div>
        </fieldset>
      </div>

      <div className="editor-field">
        <label htmlFor={`${prefix}-main-resource`}>Main resource</label>
        <select
          id={`${prefix}-main-resource`}
          name="main_resource"
          value={values.main_resource_id}
          onChange={(event) => chooseMainResource(event.target.value)}
        >
          <option value="">None</option>
          {resources.map((resource) => (
            <option key={resource.id} value={resource.id}>
              {resourceLabel(resource)}
            </option>
          ))}
        </select>
      </div>

      <fieldset className="commitment-placements-field">
        <legend>Supporting resources</legend>
        <div className="commitment-options">
          {resources.length === 0 ? (
            <p className="commitment-no-periods">No resources yet</p>
          ) : (
            resources
              .filter((resource) => resource.id !== values.main_resource_id)
              .map((resource) => (
                <label key={resource.id} className="commitment-check">
                  <input
                    type="checkbox"
                    checked={values.supporting_resource_ids.includes(resource.id)}
                    onChange={(event) =>
                      toggleSupportingResource(resource.id, event.target.checked)
                    }
                  />
                  {resourceLabel(resource)}
                </label>
              ))
          )}
        </div>
      </fieldset>

      {refusal === undefined ? null : (
        <p className="commitment-error" role="alert">
          {refusal}
        </p>
      )}
    </EditorForm>
  );
}
