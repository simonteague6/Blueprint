import { useEffect, useMemo, useState } from 'react';
import type { CommitmentState } from '../../operations/types.js';
import { COMMITMENT_STATE_LABELS } from '../labels.js';
import { CommitmentDetail } from './CommitmentDetail.js';
import { CommitmentForm, type CommitmentValues } from './CommitmentForm.js';
import { createCommitmentsStore } from './commitments.js';
import type { CommitmentsClient } from './client.js';
import { useCommitments } from './useCommitments.js';
import './commitments.css';

export function CommitmentsScreen({ client }: { client: CommitmentsClient }) {
  const store = useMemo(() => createCommitmentsStore(client), [client]);
  const state = useCommitments(store);
  const [actionError, setActionError] = useState<string>();
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    setActionError(undefined);
    setCreating(false);
    void store.load();
  }, [store]);

  async function open(id: string) {
    setActionError(undefined);
    setCreating(false);
    const message = await store.open(id);
    if (message !== undefined) setActionError(message);
  }

  async function changeState(id: string, next: CommitmentState) {
    setActionError(undefined);
    return store.setState(id, next);
  }

  async function saveEdit(id: string, values: CommitmentValues) {
    setActionError(undefined);
    return store.update(id, values);
  }

  async function saveNew(values: CommitmentValues) {
    setActionError(undefined);
    return store.create(values);
  }

  const detail = state.status === 'ready' ? state.detail : undefined;
  const panelOpen = state.status === 'ready' && (creating || detail !== undefined);

  return (
    <section className={`commitments${panelOpen ? ' editing' : ''}`} aria-label="Commitments">
      <section className="commitments-main" aria-label="Commitments list">
        <div className="commitments-head">
          <h1>Commitments</h1>
          {state.status === 'ready' ? (
            <button
              type="button"
              className="commitment-new"
              onClick={() => {
                setActionError(undefined);
                store.close();
                setCreating(true);
              }}
            >
              + New commitment
            </button>
          ) : null}
        </div>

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
      </section>

      {state.status === 'ready' ? (
        creating ? (
          <CommitmentForm
            periods={state.periods}
            onSave={saveNew}
            onClose={() => setCreating(false)}
          />
        ) : detail === undefined ? null : (
          <CommitmentDetail
            commitment={detail}
            periods={state.periods}
            onChangeState={(next) => changeState(detail.id, next)}
            onSave={(values) => saveEdit(detail.id, values)}
            onError={setActionError}
            onClose={() => {
              setActionError(undefined);
              store.close();
            }}
          />
        )
      ) : null}
    </section>
  );
}
