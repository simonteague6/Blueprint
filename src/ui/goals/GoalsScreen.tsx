import { useEffect, useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import type { GoalCommitmentReference, GoalFields, GoalItem } from '../../operations/types.js';
import { CareerDirectionBlock } from './CareerDirectionBlock.js';
import { GoalForm } from './GoalForm.js';
import { GoalSheet } from './GoalSheet.js';
import type { GoalsClient } from './client.js';
import { createGoalsStore } from './goals.js';
import { useGoals } from './useGoals.js';
import './goals.css';

interface GoalsScreenProps {
  client: GoalsClient;
  dataVersion?: number;
  /** The app-shell drawer consumes this selection; this screen only reports it. */
  onSelectCommitment?: (commitment: GoalCommitmentReference) => void;
  /** Opens the commitment form with this goal; the app shell owns the route. */
  onNewCommitment?: (goal: GoalItem) => void;
}

type FormTarget = { kind: 'create' } | { kind: 'edit'; id: string };

const NOTHING_EXPANDED: ReadonlySet<string> = new Set();

/** The one confirmation, with the count following the goal's actual links. */
function deleteConfirmation(goal: GoalItem): string {
  const links = goal.commitments.length;
  const effect = links === 1 ? 'link is' : 'links are';
  return `Delete "${goal.title}"? Its ${links} commitment ${effect} removed. The commitments themselves are kept.`;
}

export function GoalsScreen({
  client,
  onSelectCommitment,
  onNewCommitment,
  dataVersion,
}: GoalsScreenProps) {
  const store = useMemo(() => createGoalsStore(client), [client]);
  const state = useGoals(store);
  /** Undefined until the learner toggles a sheet; the first Goal starts expanded. */
  const [toggledExpanded, setToggledExpanded] = useState<ReadonlySet<string> | undefined>(
    undefined,
  );
  const [selectedCommitmentId, setSelectedCommitmentId] = useState<string>();
  const [form, setForm] = useState<FormTarget>();
  const [targetId, setTargetId] = useState<string>();
  const [actionError, setActionError] = useState<string>();

  const goals = state.status === 'ready' ? state.goals : [];
  const first = goals.find((goal) => goal.id === targetId) ?? goals[0];
  const openGoals = toggledExpanded ?? (first ? new Set([first.id]) : NOTHING_EXPANDED);

  useEffect(() => {
    setToggledExpanded(undefined);
    setForm(undefined);
    setTargetId(new URLSearchParams(location.search).get('goal') ?? undefined);
    setActionError(undefined);
  }, [store]);

  useEffect(() => {
    void store.load();
  }, [store, dataVersion]);

  useEffect(() => {
    if (!targetId || state.status !== 'ready') return;
    const target = document.getElementById(`goal-${targetId}`);
    if (!target) return;
    target.scrollIntoView({ block: 'start' });
    target.querySelector('button')?.focus({ preventScroll: true });
  }, [targetId, state.status]);

  /** Copies the open sheets (or the default before any toggle) and applies one change. */
  function updateExpanded(change: (next: Set<string>) => void) {
    setToggledExpanded((current) => {
      const next = new Set(current ?? openGoals);
      change(next);
      return next;
    });
  }

  function toggle(id: string) {
    updateExpanded((next) => {
      if (next.has(id)) next.delete(id);
      else next.add(id);
    });
  }

  function select(commitment: GoalCommitmentReference) {
    setSelectedCommitmentId(commitment.id);
    onSelectCommitment?.(commitment);
  }

  function startEdit(goal: GoalItem) {
    setActionError(undefined);
    setForm({ kind: 'edit', id: goal.id });
  }

  async function save(values: GoalFields): Promise<string | undefined> {
    if (form?.kind === 'create') {
      const created = await store.create(values);
      if (typeof created === 'string') return created;
      setToggledExpanded(new Set(openGoals).add(created.id));
      setTargetId(created.id);
      setForm(undefined);
      return undefined;
    }
    if (form?.kind === 'edit') {
      const message = await store.update(form.id, values);
      if (message === undefined) setForm(undefined);
      return message;
    }
    return undefined;
  }

  async function deleteGoal(goal: GoalItem) {
    if (!window.confirm(deleteConfirmation(goal))) return;
    setActionError(undefined);

    const message = await store.remove(goal.id);
    if (message !== undefined) {
      setActionError(message);
      return;
    }

    updateExpanded((next) => next.delete(goal.id));
  }

  return (
    <section className="goal-sheets collection" aria-label="Goals">
      <header>
        <h1>
          Goals <span>{goals.length}</span>
        </h1>
        {state.status === 'ready' && (
          <button
            className="primary-action"
            type="button"
            onClick={() => {
              setActionError(undefined);
              setForm({ kind: 'create' });
            }}
          >
            <Plus size={16} aria-hidden="true" />
            Add goal
          </button>
        )}
      </header>
      {form && (
        <GoalForm
          initial={form.kind === 'edit' ? goals.find((goal) => goal.id === form.id) : undefined}
          onSave={save}
          onCancel={() => setForm(undefined)}
        />
      )}

      {state.status === 'error' ? (
        <p className="goal-error" role="alert">
          Could not load goals: {state.error}
        </p>
      ) : null}

      {actionError === undefined ? null : (
        <p className="goal-error" role="alert">
          {actionError}
        </p>
      )}

      <div className="goal-stack">
        {state.status === 'ready' ? (
          <CareerDirectionBlock text={state.direction} onSave={store.saveDirection} />
        ) : null}

        {state.status === 'ready' && state.goals.length === 0 ? (
          <p className="goal-empty-stack">No goals yet</p>
        ) : null}

        {state.status === 'ready' ? (
          <ol className="goal-sheet-list">
            {state.goals.map((goal) => {
              const editing = form?.kind === 'edit' && form.id === goal.id;
              return (
                <GoalSheet
                  key={goal.id}
                  goal={goal}
                  expanded={openGoals.has(goal.id)}
                  selectedCommitmentId={selectedCommitmentId}
                  editing={editing}
                  onToggle={() => {
                    if (!editing) toggle(goal.id);
                  }}
                  onEdit={() => startEdit(goal)}
                  onDelete={() => void deleteGoal(goal)}
                  onNewCommitment={
                    onNewCommitment === undefined ? undefined : () => onNewCommitment(goal)
                  }
                  onSelectCommitment={select}
                />
              );
            })}
          </ol>
        ) : null}
      </div>
    </section>
  );
}
