import { COMMITMENT_STATES } from '../../operations/types.js';
import type { CommitmentItem, CommitmentState } from '../../operations/types.js';
import {
  COMMITMENT_STATE_LABELS,
  COMMITMENT_TYPE_LABELS,
  COMMITMENT_WORKLOAD_LABELS,
} from '../labels.js';

export interface CommitmentDetailProps {
  commitment: CommitmentItem;
  onChangeState: (state: CommitmentState) => Promise<string | undefined>;
  onError: (message: string) => void;
}

export function CommitmentDetail({ commitment, onChangeState, onError }: CommitmentDetailProps) {
  const isUniversityCourse = commitment.type === 'university_course';

  async function changeState(state: CommitmentState) {
    if (state === commitment.state) return;
    const message = await onChangeState(state);
    if (message !== undefined) onError(message);
  }

  return (
    <section className="commitment-detail" aria-label="Commitment detail">
      <header className="commitment-detail-head">
        <h2>{commitment.title}</h2>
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
            <dd>{commitment.credits === null ? 'Unknown' : commitment.credits}</dd>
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
