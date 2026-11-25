import { useEffect, useState } from 'react';
import type { GoalCommitmentReference, GoalItem } from '../../operations/types.js';
import { CareerDirectionBlock } from './CareerDirectionBlock.js';
import { GoalSheet } from './GoalSheet.js';
import type { GoalsClient } from './client.js';
import './goals.css';

interface GoalsScreenProps {
  client: GoalsClient;
  /** The app-shell drawer consumes this selection; this screen only reports it. */
  onSelectCommitment?: (commitment: GoalCommitmentReference) => void;
}

type GoalsState =
  | { status: 'loading' }
  | { status: 'error'; error: string }
  | { status: 'ready'; goals: GoalItem[]; direction: string | null };

export function GoalsScreen({ client, onSelectCommitment }: GoalsScreenProps) {
  const [state, setState] = useState<GoalsState>({ status: 'loading' });
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [selectedCommitmentId, setSelectedCommitmentId] = useState<string>();

  useEffect(() => {
    let cancelled = false;
    setState({ status: 'loading' });

    void (async () => {
      try {
        const [page, direction] = await Promise.all([
          client.listGoals(),
          client.getCareerDirection(),
        ]);
        if ('error' in page) throw new Error(page.error.message);
        if ('error' in direction) throw new Error(direction.error.message);
        const reads = await Promise.all(page.items.map((summary) => client.getGoal(summary.id)));
        const goals: GoalItem[] = [];
        for (const read of reads) {
          if ('error' in read) throw new Error(read.error.message);
          goals.push(read.item);
        }
        if (cancelled) return;
        setState({ status: 'ready', goals, direction: direction.item.text });
        setExpanded(new Set(goals.length === 0 ? [] : [goals[0].id]));
      } catch (cause) {
        if (cancelled) return;
        setState({
          status: 'error',
          error: cause instanceof Error ? cause.message : String(cause),
        });
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [client]);

  function toggle(id: string) {
    const next = new Set(expanded);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setExpanded(next);
  }

  function select(commitment: GoalCommitmentReference) {
    setSelectedCommitmentId(commitment.id);
    onSelectCommitment?.(commitment);
  }

  return (
    <section className="goal-sheets" aria-label="Goals">
      <h1>Goals</h1>

      {state.status === 'error' ? (
        <p className="goal-error" role="alert">
          Could not load goals: {state.error}
        </p>
      ) : null}

      {state.status === 'ready' ? (
        <CareerDirectionBlock client={client} initialText={state.direction} />
      ) : null}

      {state.status === 'ready' && state.goals.length === 0 ? (
        <p className="goal-empty-stack">No goals yet</p>
      ) : null}

      {state.status === 'ready' && state.goals.length > 0 ? (
        <ol className="goal-sheet-list">
          {state.goals.map((goal) => (
            <GoalSheet
              key={goal.id}
              goal={goal}
              expanded={expanded.has(goal.id)}
              selectedCommitmentId={selectedCommitmentId}
              onToggle={() => toggle(goal.id)}
              onSelectCommitment={select}
            />
          ))}
        </ol>
      ) : null}
    </section>
  );
}
