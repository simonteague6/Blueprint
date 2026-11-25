import type {
  CommitmentState,
  CommitmentType,
  GoalCommitmentReference,
  GoalFields,
  GoalItem,
} from '../../operations/types.js';
import { GoalForm } from './GoalForm.js';

const SMART_COMPONENTS: Array<[keyof GoalFields, string]> = [
  ['specific', 'Specific outcome'],
  ['measurable', 'Measurable success'],
  ['achievable', 'Achievable scope'],
  ['relevant', 'Relevance'],
  ['target_timeframe', 'Target timeframe'],
];

const TYPE_LABELS: Record<CommitmentType, string> = {
  university_course: 'University course',
  course: 'Course',
  certification: 'Certification',
  reading: 'Reading',
  video: 'Video',
  practice: 'Practice',
  project: 'Project',
};

const STATE_LABELS: Record<CommitmentState, string> = {
  planned: 'Planned',
  active: 'Active',
  paused: 'Paused',
  completed: 'Completed',
  dropped: 'Dropped',
};

interface GoalSheetProps {
  goal: GoalItem;
  expanded: boolean;
  selectedCommitmentId?: string;
  editing: boolean;
  canEdit: boolean;
  onToggle: () => void;
  onEdit: () => void;
  onSave: (values: GoalFields) => Promise<string | undefined>;
  onCancel: () => void;
  onDelete: () => void;
  onSelectCommitment: (commitment: GoalCommitmentReference) => void;
}

export function GoalSheet({
  goal,
  expanded,
  selectedCommitmentId,
  editing,
  canEdit,
  onToggle,
  onEdit,
  onSave,
  onCancel,
  onDelete,
  onSelectCommitment,
}: GoalSheetProps) {
  const bodyId = `goal-body-${goal.id}`;

  return (
    <li>
      <article className={`goal-sheet${expanded ? ' open' : ''}`}>
        <button
          type="button"
          className="goal-sheet-head"
          aria-expanded={expanded}
          aria-controls={bodyId}
          onClick={onToggle}
        >
          <span className="goal-sheet-title">
            <span className="goal-title">{goal.title}</span>
            {expanded ? null : <span className="goal-time">{goal.target_timeframe}</span>}
          </span>
          <span className="goal-count">
            <span className="num">{goal.commitments.length}</span>{' '}
            {goal.commitments.length === 1 ? 'commitment' : 'commitments'}
          </span>
          <span className="sheet-caret" aria-hidden="true">
            {expanded ? '−' : '+'}
          </span>
        </button>

        <div id={bodyId}>
          {expanded ? (
            editing ? (
              <GoalForm initial={goal} onSave={onSave} onCancel={onCancel} />
            ) : (
              <>
                {canEdit ? (
                  <div className="goal-sheet-tools">
                    <button
                      type="button"
                      className="goal-edit"
                      aria-label={`Edit ${goal.title}`}
                      onClick={onEdit}
                    >
                      ✎
                    </button>
                  </div>
                ) : null}
                <dl className="smart">
                  {SMART_COMPONENTS.map(([field, label]) => (
                    <div className="smart-row" key={field}>
                      <dt>{label}</dt>
                      <dd>{goal[field]}</dd>
                    </div>
                  ))}
                </dl>
              </>
            )
          ) : (
            <p className="goal-success">
              <span>Success</span> {goal.measurable}
            </p>
          )}

          {goal.commitments.length === 0 ? (
            <p className="goal-empty">No commitments linked yet.</p>
          ) : (
            <ul className="goal-commitments">
              {goal.commitments.map((commitment) => (
                <li key={commitment.id}>
                  <button
                    type="button"
                    className={`goal-commitment${
                      commitment.id === selectedCommitmentId ? ' selected' : ''
                    }`}
                    aria-pressed={commitment.id === selectedCommitmentId}
                    onClick={() => onSelectCommitment(commitment)}
                  >
                    <span className="gc-title">{commitment.title}</span>
                    <span className="type">
                      {commitment.course_code ?? TYPE_LABELS[commitment.type]}
                    </span>
                    <span className={`state ${commitment.state}`}>
                      {STATE_LABELS[commitment.state]}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}

          {expanded && !editing ? (
            <button type="button" className="goal-delete" onClick={onDelete}>
              Delete goal
            </button>
          ) : null}
        </div>
      </article>
    </li>
  );
}
