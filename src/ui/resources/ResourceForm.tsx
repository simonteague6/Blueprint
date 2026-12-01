import { useId, useState, type FormEvent } from 'react';
import {
  RESOURCE_NOTE_MAX,
  RESOURCE_TITLE_MAX,
  RESOURCE_URL_MAX,
} from '../../operations/limits.js';
import { messageOf } from '../message.js';
import type { ResourceFields } from './resources.js';

const FIELDS: ReadonlyArray<{ key: keyof ResourceFields; label: string; max: number }> = [
  { key: 'title', label: 'Title', max: RESOURCE_TITLE_MAX },
  { key: 'url', label: 'URL', max: RESOURCE_URL_MAX },
  { key: 'note', label: 'Note', max: RESOURCE_NOTE_MAX },
];

type Draft = Record<keyof ResourceFields, string>;

function cleaned(value: string | null | undefined): string | null {
  const trimmed = value?.trim() ?? '';
  return trimmed === '' ? null : trimmed;
}

export interface ResourceFormProps {
  initial?: ResourceFields;
  /** Resolves to a refusal message, or undefined once the write is saved. */
  onSave(values: ResourceFields): Promise<string | undefined>;
  onCancel(): void;
}

export function ResourceForm({ initial, onSave, onCancel }: ResourceFormProps) {
  const [values, setValues] = useState<Draft>({
    title: initial?.title ?? '',
    url: initial?.url ?? '',
    note: initial?.note ?? '',
  });
  const [refusal, setRefusal] = useState<string>();
  const [busy, setBusy] = useState(false);
  const prefix = useId();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;

    setRefusal(undefined);
    setBusy(true);
    try {
      const message = await onSave({
        title: cleaned(values.title),
        url: cleaned(values.url),
        note: cleaned(values.note),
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
      className="resource-form"
      onSubmit={submit}
      noValidate
      aria-labelledby={`${prefix}-heading`}
    >
      <h2 className="resource-form-title" id={`${prefix}-heading`}>
        {initial === undefined ? 'Add resource' : 'Edit resource'}
      </h2>
      {FIELDS.map(({ key, label, max }) => {
        const id = `${prefix}-${key}`;
        const length = values[key].length;
        return (
          <div className="resource-field" key={key}>
            <div className="resource-field-head">
              <label htmlFor={id}>{label}</label>
              {length >= max - 20 ? (
                <span className="resource-counter">
                  {length}/{max}
                </span>
              ) : null}
            </div>
            <input
              id={id}
              name={key}
              value={values[key]}
              maxLength={max}
              onChange={(event) => setValues({ ...values, [key]: event.target.value })}
            />
          </div>
        );
      })}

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
