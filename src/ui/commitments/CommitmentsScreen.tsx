import { useEffect, useMemo, useState } from 'react';
import type { CommitmentState } from '../../operations/types.js';
import { COMMITMENT_STATE_LABELS } from '../labels.js';
import { CommitmentDetail } from './CommitmentDetail.js';
import { createCommitmentsStore } from './commitments.js';
import type { CommitmentsClient } from './client.js';
import { useCommitments } from './useCommitments.js';
import './commitments.css';

export function CommitmentsScreen({ client }: { client: CommitmentsClient }) {
  const store = useMemo(() => createCommitmentsStore(client), [client]);
  const state = useCommitments(store);
  const [actionError, setActionError] = useState<string>();

  useEffect(() => {
    setActionError(undefined);
    void store.load();
  }, [store]);

  async function open(id: string) {
    setActionError(undefined);
    const message = await store.open(id);
    if (message !== undefined) setActionError(message);
  }

  async function changeState(id: string, next: CommitmentState) {
    setActionError(undefined);
    return store.setState(id, next);
  }

  const detail = state.status === 'ready' ? state.detail : undefined;

  return (
    <section className="commitments" aria-label="Commitments">
      <h1>Commitments</h1>

      {state.status === 'error' ? (
        <p className="commitment-error" role="alert">
          Could not load commitments: {state.error}
        </p>
      ) : null}

      {actionError === undefined ? null : (
        <p className="commitment-error" role="alert">
          {actionError}
        </p>
      )}

      {state.status === 'ready' && state.commitments.length === 0 ? (
        <p className="commitment-empty">No commitments yet</p>
      ) : null}

      {state.status === 'ready' && state.commitments.length > 0 ? (
        <ul className="commitment-list">
          {state.commitments.map((commitment) => (
            <li key={commitment.id}>
              <button
                type="button"
                className={`commitment-row${detail?.id === commitment.id ? ' selected' : ''}`}
                aria-pressed={detail?.id === commitment.id}
                onClick={() => void open(commitment.id)}
              >
                <span className="commitment-row-title">{commitment.title}</span>
                <span className={`state ${commitment.state}`}>
                  {COMMITMENT_STATE_LABELS[commitment.state]}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      {detail === undefined ? null : (
        <CommitmentDetail
          commitment={detail}
          onChangeState={(next) => changeState(detail.id, next)}
          onError={setActionError}
        />
      )}
    </section>
  );
}
