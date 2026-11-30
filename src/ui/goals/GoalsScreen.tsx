import { useEffect, useState, type FormEvent } from 'react';
import type { GoalCommitmentReference, GoalFields, GoalItem } from '../../operations/types.js';
import { messageOf } from '../message.js';
import { CareerDirectionBlock } from './CareerDirectionBlock.js';
import { GoalForm } from './GoalForm.js';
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

type FormTarget = { kind: 'create'; title: string } | { kind: 'edit'; id: string };

/** The one confirmation, with the count following the goal's actual links. */
function deleteConfirmation(goal: GoalItem): string {
  const links = goal.commitments.length;
  const effect = links === 1 ? 'link is' : 'links are';
  return `Delete "${goal.title}"? Its ${links} commitment ${effect} removed. The commitments themselves are kept.`;
}

export function GoalsScreen({ client, onSelectCommitment }: GoalsScreenProps) {
  const [state, setState] = useState<GoalsState>({ status: 'loading' });
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [selectedCommitmentId, setSelectedCommitmentId] = useState<string>();
  const [tokens, setTokens] = useState<ReadonlyMap<string, string>>(new Map());
  const [form, setForm] = useState<FormTarget>();
  const [newGoalTitle, setNewGoalTitle] = useState('');
  const [actionError, setActionError] = useState<string>();

  function setToken(id: string, token: string) {
    setTokens((current) => new Map(current).set(id, token));
  }

  function dropToken(id: string) {
    setTokens((current) => {
      const next = new Map(current);
      next.delete(id);
      return next;
    });
  }

  useEffect(() => {
    let cancelled = false;
    setState({ status: 'loading' });
    setTokens(new Map());
    setForm(undefined);
    setNewGoalTitle('');
    setActionError(undefined);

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
        const readTokens = new Map<string, string>();
        for (const read of reads) {
          if ('error' in read) throw new Error(read.error.message);
          goals.push(read.item);
          readTokens.set(read.item.id, read.read_token);
        }
        if (cancelled) return;
        setState({ status: 'ready', goals, direction: direction.item.text });
        setTokens(readTokens);
        setExpanded(new Set(goals.length === 0 ? [] : [goals[0].id]));
      } catch (cause) {
        if (cancelled) return;
        setState({ status: 'error', error: messageOf(cause) });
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

  function startCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setActionError(undefined);
    setForm({ kind: 'create', title: newGoalTitle.trim() });
    setNewGoalTitle('');
  }

  async function startEdit(goal: GoalItem) {
    setActionError(undefined);
    const token = tokens.get(goal.id);
    if (token !== undefined) {
      setForm({ kind: 'edit', id: goal.id });
      return;
    }

    try {
      const read = await client.getGoal(goal.id);
      if ('error' in read) throw new Error(read.error.message);
      setState((current) =>
        current.status === 'ready'
          ? {
              ...current,
              goals: current.goals.map((item) => (item.id === goal.id ? read.item : item)),
            }
          : current,
      );
      setToken(goal.id, read.read_token);
      setForm({ kind: 'edit', id: goal.id });
    } catch (cause) {
      setActionError(messageOf(cause));
    }
  }

  async function save(values: GoalFields): Promise<string | undefined> {
    if (form?.kind === 'create') return createGoal(values);
    if (form?.kind === 'edit') return updateGoal(form.id, values);
    return undefined;
  }

  async function createGoal(values: GoalFields): Promise<string | undefined> {
    const result = await client.applyChanges({
      read_tokens: [],
      changes: [{ op: 'create_goal', data: values }],
    });
    if (!result.applied) return result.errors[0]?.message ?? 'Could not save the goal.';
    const applied = result.results[0];
    if (applied === undefined) return 'Could not save the goal.';

    const goal: GoalItem = { ...values, id: applied.id, commitments: [] };
    setState((current) =>
      current.status === 'ready' ? { ...current, goals: [...current.goals, goal] } : current,
    );
    setExpanded((current) => new Set(current).add(applied.id));
    setForm(undefined);
    return undefined;
  }

  async function deleteGoal(goal: GoalItem) {
    if (!window.confirm(deleteConfirmation(goal))) return;
    setActionError(undefined);

    try {
      let token = tokens.get(goal.id);
      if (token === undefined) {
        const read = await client.getGoal(goal.id);
        if ('error' in read) throw new Error(read.error.message);
        token = read.read_token;
        setToken(goal.id, read.read_token);
      }

      const result = await client.applyChanges({
        read_tokens: [token],
        changes: [{ op: 'delete_goal', id: goal.id }],
      });
      if (!result.applied) {
        // The evidence may no longer match; a retry rereads the goal first.
        dropToken(goal.id);
        setActionError(result.errors[0]?.message ?? 'Could not delete the goal.');
        return;
      }

      setState((current) =>
        current.status === 'ready'
          ? { ...current, goals: current.goals.filter((item) => item.id !== goal.id) }
          : current,
      );
      dropToken(goal.id);
      setExpanded((current) => {
        const next = new Set(current);
        next.delete(goal.id);
        return next;
      });
    } catch (cause) {
      setActionError(messageOf(cause));
    }
  }

  async function updateGoal(id: string, values: GoalFields): Promise<string | undefined> {
    if (state.status !== 'ready') return 'The goals are not loaded.';
    const current = state.goals.find((goal) => goal.id === id);
    if (current === undefined) return 'This goal no longer exists.';

    const changed: Partial<GoalFields> = {};
    for (const field of Object.keys(values) as Array<keyof GoalFields>) {
      if (values[field] !== current[field]) changed[field] = values[field];
    }
    if (Object.keys(changed).length === 0) {
      setForm(undefined);
      return undefined;
    }

    const token = tokens.get(id);
    const result = await client.applyChanges({
      read_tokens: token === undefined ? [] : [token],
      changes: [{ op: 'update_goal', id, data: changed }],
    });
    if (!result.applied) {
      // The evidence may no longer match; reopening the form rereads it.
      dropToken(id);
      return result.errors[0]?.message ?? 'Could not save the goal.';
    }

    setState((latest) =>
      latest.status === 'ready'
        ? {
            ...latest,
            goals: latest.goals.map((goal) => (goal.id === id ? { ...goal, ...values } : goal)),
          }
        : latest,
    );
    dropToken(id);
    setForm(undefined);
    return undefined;
  }

  return (
    <section className="goal-sheets" aria-label="Goals">
      <h1>Goals</h1>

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

      {state.status === 'ready' ? (
        <CareerDirectionBlock client={client} initialText={state.direction} />
      ) : null}

      {state.status === 'ready' && state.goals.length === 0 ? (
        <p className="goal-empty-stack">No goals yet</p>
      ) : null}

      {state.status === 'ready' ? (
        <>
          <ol className="goal-sheet-list">
            {state.goals.map((goal) => {
              const editing = form?.kind === 'edit' && form.id === goal.id;
              return (
                <GoalSheet
                  key={goal.id}
                  goal={goal}
                  expanded={expanded.has(goal.id)}
                  selectedCommitmentId={selectedCommitmentId}
                  editing={editing}
                  canEdit={form === undefined && expanded.has(goal.id)}
                  onToggle={() => {
                    if (!editing) toggle(goal.id);
                  }}
                  onEdit={() => void startEdit(goal)}
                  onSave={save}
                  onCancel={() => setForm(undefined)}
                  onDelete={() => void deleteGoal(goal)}
                  onSelectCommitment={select}
                />
              );
            })}

            <li>
              {form?.kind === 'create' ? (
                <article className="goal-sheet open goal-sheet-new">
                  <div className="goal-sheet-head goal-sheet-head-static">
                    <span className="goal-sheet-title">
                      <span className="goal-title">New goal</span>
                    </span>
                  </div>
                  <GoalForm
                    initial={form.title === '' ? undefined : { title: form.title }}
                    onSave={save}
                    onCancel={() => setForm(undefined)}
                  />
                </article>
              ) : form === undefined ? (
                <form className="goal-new-row" onSubmit={startCreate}>
                  <label htmlFor="new-goal">New goal</label>
                  <input
                    id="new-goal"
                    value={newGoalTitle}
                    placeholder="What do you want to do?"
                    onChange={(event) => setNewGoalTitle(event.target.value)}
                  />
                  <button type="submit">Add goal</button>
                </form>
              ) : null}
            </li>
          </ol>
        </>
      ) : null}
    </section>
  );
}
