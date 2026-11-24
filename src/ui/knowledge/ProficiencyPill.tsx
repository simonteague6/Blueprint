import type { TopicProficiency } from '../../operations/types.js';

/** The five reportable levels and their labels, ordered weakest to strongest. */
export const PROFICIENCY_LEVELS: ReadonlyArray<{ value: TopicProficiency; label: string }> = [
  { value: 'none', label: 'None' },
  { value: 'beginner', label: 'Beginner' },
  { value: 'intermediate', label: 'Intermediate' },
  { value: 'advanced', label: 'Advanced' },
  { value: 'expert', label: 'Expert' },
];

export function ProficiencyPill({ proficiency }: { proficiency: TopicProficiency | null }) {
  if (proficiency === null) {
    return (
      <span className="pill pill-unreported" data-proficiency="unreported">
        Unreported
      </span>
    );
  }

  if (proficiency === 'none') {
    return (
      <span className="pill pill-none" data-proficiency="none">
        None
      </span>
    );
  }

  const level = PROFICIENCY_LEVELS.findIndex((entry) => entry.value === proficiency);

  return (
    <span className={`pill pill-${proficiency}`} data-proficiency={proficiency}>
      <span className="pill-meter" aria-hidden="true">
        {[1, 2, 3, 4].map((segment) => (
          <i key={segment} className={segment <= level ? 'on' : undefined} />
        ))}
      </span>
      <span>{PROFICIENCY_LEVELS[level]?.label}</span>
    </span>
  );
}
