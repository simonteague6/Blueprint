import { useState, type FormEvent } from 'react';
import type { TopicItem, TopicSummary } from '../../operations/types.js';
import type { KnowledgeClient } from './client.js';
import { moveTopic } from './store.js';
import './knowledge.css';

export interface MoveControlProps {
  client: KnowledgeClient;
  topic: TopicItem;
  /** Topics currently shown in the outline; these are the pickable parents. */
  candidates: TopicSummary[];
  onMoved: (parent: TopicSummary | null) => Promise<void>;
}

export function MoveControl({ client, topic, candidates, onMoved }: MoveControlProps) {
  const [parentId, setParentId] = useState(topic.parent?.id ?? '');
  const [error, setError] = useState<string>();

  const options = candidates.filter((candidate) => candidate.id !== topic.id);
  if (topic.parent && !options.some((option) => option.id === topic.parent?.id)) {
    options.push({
      id: topic.parent.id,
      name: topic.parent.name,
      path: topic.parent.name,
      proficiency: null,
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
      const result = await moveTopic(client, topic.id, target?.id ?? null);
      if (!result.applied) {
        setError(result.errors[0]?.message ?? 'Could not move the topic.');
        return;
      }
      await onMoved(target ?? null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }

  return (
    <section className="editor-section" aria-label="Move">
      <h3>Move</h3>
      <form className="field-row" onSubmit={submit}>
        <label htmlFor="topic-parent">New parent</label>
        <select
          id="topic-parent"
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
        <button type="submit">Move topic</button>
      </form>
      {error ? (
        <p className="knowledge-error" role="alert">
          {error}
        </p>
      ) : null}
    </section>
  );
}
