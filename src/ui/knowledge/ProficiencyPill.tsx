import type { TopicProficiency } from '../../operations/types.js';

const LABELS: Record<TopicProficiency, string> = {
  none: 'None',
  beginner: 'Beginner',
  intermediate: 'Intermediate',
  advanced: 'Advanced',
  expert: 'Expert',
};

const FILL: Record<Exclude<TopicProficiency, 'none'>, number> = {
  beginner: 1,
  intermediate: 2,
  advanced: 3,
  expert: 4,
};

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

  return (
    <span className={`pill pill-${proficiency}`} data-proficiency={proficiency}>
      <span className="pill-meter" aria-hidden="true">
        {[1, 2, 3, 4].map((segment) => (
          <i key={segment} className={segment <= FILL[proficiency] ? 'on' : undefined} />
        ))}
      </span>
      <span>{LABELS[proficiency]}</span>
    </span>
  );
}
