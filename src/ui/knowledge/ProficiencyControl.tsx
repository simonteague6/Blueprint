import type { TopicProficiency } from '../../operations/types.js';
import { ProficiencyPill } from './ProficiencyPill.js';

const LEVELS: Array<{ value: TopicProficiency; label: string }> = [
  { value: 'none', label: 'None' },
  { value: 'beginner', label: 'Beginner' },
  { value: 'intermediate', label: 'Intermediate' },
  { value: 'advanced', label: 'Advanced' },
  { value: 'expert', label: 'Expert' },
];

export interface ProficiencyControlProps {
  value: TopicProficiency | null;
  busy?: boolean;
  error?: string;
  onChange: (proficiency: TopicProficiency | null) => void;
}

export function ProficiencyControl({ value, busy, error, onChange }: ProficiencyControlProps) {
  return (
    <section className="editor-section" aria-label="Proficiency">
      <h3>Proficiency</h3>
      <div className="proficiency-current">
        <ProficiencyPill proficiency={value} />
      </div>
      <div
        className="proficiency-options"
        role="radiogroup"
        aria-label="Proficiency level"
        aria-busy={busy}
      >
        {LEVELS.map((level) => (
          <label key={level.value}>
            <input
              type="radio"
              name="proficiency"
              value={level.value}
              checked={value === level.value}
              disabled={busy}
              onChange={() => onChange(level.value)}
            />
            {level.label}
          </label>
        ))}
      </div>
      <button
        type="button"
        className="proficiency-clear"
        aria-label="Clear rating (Unreported)"
        disabled={busy || value === null}
        onClick={() => onChange(null)}
      >
        Clear rating
      </button>
      {error ? (
        <p className="knowledge-error" role="alert">
          {error}
        </p>
      ) : null}
    </section>
  );
}
