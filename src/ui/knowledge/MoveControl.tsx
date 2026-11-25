import { useEffect, useState, type FormEvent } from 'react';
import { messageOf, type TopicStore } from './topics.js';
import { useTopics } from './useTopics.js';
import './knowledge.css';

export interface MoveControlProps {
  store: TopicStore;
}

export function MoveControl({ store }: MoveControlProps) {
  const state = useTopics(store);
  const open = state.open;
  const read = open?.read;
  const currentParentId = read?.item.parent?.id ?? '';
  const [parentId, setParentId] = useState(currentParentId);
  const [error, setError] = useState<string>();

  useEffect(() => {
    setParentId(currentParentId);
  }, [currentParentId]);

  if (open === undefined || read === undefined) return null;

  const topicId = open.id;
  const candidates =
    state.tree === undefined ? (state.error === undefined ? undefined : []) : store.allSummaries();
  const options = (candidates ?? []).filter((candidate) => candidate.id !== open.id);
  const parent = read.item.parent;
  if (parent && !options.some((option) => option.id === parent.id)) {
    options.push({
      id: parent.id,
      name: parent.name,
      path: parent.name,
      proficiency: null,
      has_children: false,
    });
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const target =
      parentId === '' ? null : (options.find((option) => option.id === parentId) ?? undefined);
    if (parentId !== '' && target === undefined) {
      setError('Choose a parent topic.');
      return;
    }
    setError(undefined);
    try {
      const result = await store.move(topicId, target?.id ?? null);
      if (!result.applied) {
        setError(result.errors[0]?.message ?? 'Could not move the topic.');
      }
    } catch (cause) {
      setError(messageOf(cause));
    }
  }

  return (
    <section className="editor-section" aria-label="Parent topic">
      <h3>Parent topic</h3>
      {state.tree === undefined && state.error ? (
        <p className="knowledge-error" role="alert">
          Could not load parent topics: {state.error}
        </p>
      ) : null}
      {candidates === undefined ? (
        <p className="knowledge-muted">Loading parent topics...</p>
      ) : (
        <form className="field-row parent-row" onSubmit={submit}>
          <select
            id="topic-parent"
            aria-label="Parent"
            value={parentId}
            onChange={(event) => setParentId(event.target.value)}
          >
            <option value="">Top level</option>
            {options.map((option) => (
              <option key={option.id} value={option.id}>
                {option.path}
              </option>
            ))}
          </select>
          <button type="submit">Change</button>
        </form>
      )}
      {error ? (
        <p className="knowledge-error" role="alert">
          {error}
        </p>
      ) : null}
    </section>
  );
}
