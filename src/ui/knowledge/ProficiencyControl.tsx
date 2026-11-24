import type { TopicProficiency } from '../../operations/types.js';
import { PROFICIENCY_LEVELS, ProficiencyPill } from './ProficiencyPill.js';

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
        {PROFICIENCY_LEVELS.map((level) => (
          <label key={level.value} className="proficiency-option">
            <input
              type="radio"
              name="proficiency"
              value={level.value}
              checked={value === level.value}
              disabled={busy}
              onChange={() => onChange(level.value)}
            />
            <span>{level.label}</span>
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
