import { useEffect, useState } from 'react';
import { COMMITMENT_STATES } from '../../operations/types.js';
import type { CommitmentItem, CommitmentState, PeriodSummary } from '../../operations/types.js';
import {
  COMMITMENT_STATE_LABELS,
  COMMITMENT_TYPE_LABELS,
  COMMITMENT_WORKLOAD_LABELS,
} from '../labels.js';
import { PencilIcon } from '../PencilIcon.js';
import { CommitmentForm, type CommitmentValues } from './CommitmentForm.js';
import { formatCredits } from './credits.js';

export interface CommitmentDetailProps {
  commitment: CommitmentItem;
  periods: PeriodSummary[];
  onChangeState: (state: CommitmentState) => Promise<string | undefined>;
  onSave: (values: CommitmentValues) => Promise<string | undefined>;
  onError: (message: string) => void;
  onClose: () => void;
}

export function CommitmentDetail({
  commitment,
  periods,
  onChangeState,
  onSave,
  onError,
  onClose,
}: CommitmentDetailProps) {
  const [editing, setEditing] = useState(false);
  const isUniversityCourse = commitment.type === 'university_course';

  // Opening another record starts from its own view, never a stale draft.
  useEffect(() => {
    setEditing(false);
  }, [commitment.id]);

  async function changeState(state: CommitmentState) {
    if (state === commitment.state) return;
    const message = await onChangeState(state);
    if (message !== undefined) onError(message);
  }

  return (
    <section className="commitment-detail" aria-label="Commitment detail">
      <header className="commitment-detail-head">
        <div className="commitment-detail-title">
          <h2>{commitment.title}</h2>
          {editing ? null : (
            <>
              <button
                type="button"
                className="commitment-edit"
                aria-label={`Edit ${commitment.title}`}
                onClick={() => setEditing(true)}
              >
                <PencilIcon />
              </button>
              <button
                type="button"
                className="commitment-close"
                aria-label={`Close ${commitment.title}`}
                onClick={onClose}
              >
                ×
              </button>
            </>
          )}
        </div>
        <div className="commitment-badges">
          <span className="commitment-type">{COMMITMENT_TYPE_LABELS[commitment.type]}</span>
          {isUniversityCourse && commitment.course_code !== null ? (
            <span className="commitment-code">{commitment.course_code}</span>
          ) : null}
          <span className={`state ${commitment.state}`}>
            {COMMITMENT_STATE_LABELS[commitment.state]}
          </span>
        </div>
      </header>

      {editing ? (
        <CommitmentForm
          initial={commitment}
          periods={periods}
          onSave={onSave}
          onClose={() => setEditing(false)}
        />
      ) : (
        <dl className="commitment-facts">
          <div>
            <dt>Workload</dt>
            <dd>
              {commitment.workload === null
                ? 'Not recorded'
                : COMMITMENT_WORKLOAD_LABELS[commitment.workload]}
            </dd>
          </div>
          {isUniversityCourse ? (
            <div>
              <dt>Credits</dt>
              <dd>{commitment.credits === null ? 'Unknown' : formatCredits(commitment.credits)}</dd>
            </div>
          ) : null}
          <div>
            <dt>Placements</dt>
            <dd>
              {commitment.periods.length === 0 ? (
                'None'
              ) : (
                <ul className="commitment-placements" aria-label="Placements">
                  {commitment.periods.map((period) => (
                    <li key={period.id}>{period.name}</li>
                  ))}
                </ul>
              )}
            </dd>
          </div>
        </dl>
      )}

      <div className="commitment-states" role="group" aria-label="State">
        {COMMITMENT_STATES.map((state) => (
          <button
            key={state}
            type="button"
            aria-pressed={state === commitment.state}
            className={`commitment-state${state === commitment.state ? ' current' : ''}`}
            onClick={() => void changeState(state)}
          >
            {COMMITMENT_STATE_LABELS[state]}
          </button>
        ))}
      </div>
    </section>
  );
}
