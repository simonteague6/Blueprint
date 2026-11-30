import { useState } from 'react';
import { CAREER_DIRECTION_MAX } from '../../operations/limits.js';
import { messageOf } from '../message.js';
import { PencilIcon } from './PencilIcon.js';
import type { GoalsClient } from './client.js';

const LIMIT = CAREER_DIRECTION_MAX;
const COUNTER_THRESHOLD = LIMIT - 20;

interface CareerDirectionBlockProps {
  client: GoalsClient;
  initialText: string | null;
}

export function CareerDirectionBlock({ client, initialText }: CareerDirectionBlockProps) {
  const [text, setText] = useState(initialText);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(initialText ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();

  function startEditing() {
    setDraft(text ?? '');
    setError(undefined);
    setEditing(true);
  }

  function cancel() {
    setDraft(text ?? '');
    setError(undefined);
    setEditing(false);
  }

  async function save() {
    const trimmed = draft.trim();
    const next = trimmed === '' ? null : trimmed;
    setSaving(true);
    setError(undefined);
    try {
      // The direction is context, so every save rereads it before writing.
      const read = await client.getCareerDirection();
      if ('error' in read) throw new Error(read.error.message);
      const result = await client.applyChanges({
        read_tokens: [read.read_token],
        changes: [{ op: 'set_career_direction', data: { text: next } }],
      });
      if (!result.applied) {
        throw new Error(result.errors[0]?.message ?? 'Could not save the career direction.');
      }
      setText(next);
      setDraft(next ?? '');
      setEditing(false);
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="goal-direction" aria-label="Career direction">
      <div className="goal-direction-head">
        <h2 className="goal-direction-title">Career direction</h2>
        {editing ? null : (
          <button
            type="button"
            className="goal-direction-icon"
            aria-label="Edit career direction"
            onClick={startEditing}
          >
            <PencilIcon />
          </button>
        )}
      </div>

      {editing ? (
        <div className="goal-direction-editor">
          <textarea
            className="goal-direction-input"
            aria-label="Career direction"
            maxLength={LIMIT}
            rows={4}
            value={draft}
            onChange={(event) => setDraft(event.target.value.slice(0, LIMIT))}
            autoFocus
          />
          <div className="goal-direction-actions">
            {draft.length >= COUNTER_THRESHOLD ? (
              <span className="goal-direction-counter">
                {draft.length}/{LIMIT}
              </span>
            ) : null}
            <button
              type="button"
              className="goal-direction-action"
              onClick={cancel}
              disabled={saving}
            >
              Cancel
            </button>
            <button
              type="button"
              className="goal-direction-action save"
              aria-label="Save career direction"
              onClick={() => void save()}
              disabled={saving}
            >
              ✓
            </button>
          </div>
          {error ? (
            <p className="goal-error" role="alert">
              {error}
            </p>
          ) : null}
        </div>
      ) : text === null ? (
        <button type="button" className="goal-direction-add" onClick={startEditing}>
          Add direction
        </button>
      ) : (
        <p className="goal-direction-text">{text}</p>
      )}
    </section>
  );
}
