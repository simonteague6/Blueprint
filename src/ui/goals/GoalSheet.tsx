import type { GoalCommitmentReference, GoalFields, GoalItem } from '../../operations/types.js';
import { COMMITMENT_STATE_LABELS, COMMITMENT_TYPE_LABELS } from '../labels.js';
import { GOAL_FIELDS } from './fields.js';
import { GoalForm } from './GoalForm.js';
import { PencilIcon } from '../PencilIcon.js';

const SMART_FIELDS = GOAL_FIELDS.slice(1);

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
  onNewCommitment?: () => void;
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
  onNewCommitment,
  onSelectCommitment,
}: GoalSheetProps) {
  const bodyId = `goal-body-${goal.id}`;

  return (
    <li>
      <article className={`goal-sheet${expanded ? ' open' : ''}`}>
        <div className="goal-sheet-head">
          <button
            type="button"
            className="goal-sheet-toggle"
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
          {expanded && canEdit && !editing ? (
            <button
              type="button"
              className="goal-edit"
              aria-label={`Edit ${goal.title}`}
              onClick={onEdit}
            >
              <PencilIcon />
            </button>
          ) : null}
        </div>

        <div id={bodyId}>
          {expanded ? (
            editing ? (
              <GoalForm initial={goal} onSave={onSave} onCancel={onCancel} />
            ) : (
              <>
                <dl className="smart">
                  {SMART_FIELDS.map(({ key, label }) => (
                    <div className="smart-row" key={key}>
                      <dt>{label}</dt>
                      <dd>{goal[key]}</dd>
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
                      {commitment.course_code ?? COMMITMENT_TYPE_LABELS[commitment.type]}
                    </span>
                    <span className={`state ${commitment.state}`}>
                      {COMMITMENT_STATE_LABELS[commitment.state]}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}

          {expanded && !editing ? (
            <div className="goal-actions">
              {onNewCommitment ? (
                <button type="button" className="goal-new-commitment" onClick={onNewCommitment}>
                  New commitment for this goal
                </button>
              ) : null}
              <button type="button" className="goal-delete" onClick={onDelete}>
                Delete goal
              </button>
            </div>
          ) : null}
        </div>
      </article>
    </li>
  );
}
