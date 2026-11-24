import { useEffect, useState, type FormEvent } from 'react';
import type { TopicItem, TopicSummary } from '../../operations/types.js';
import type { KnowledgeClient } from './client.js';
import { entriesOf, messageOf, moveTopic, readOutline, summariesOf } from './store.js';
import './knowledge.css';

export interface MoveControlProps {
  client: KnowledgeClient;
  topic: TopicItem;
  onMoved: (parent: TopicSummary | null) => Promise<void>;
}

export function MoveControl({ client, topic, onMoved }: MoveControlProps) {
  const [parentId, setParentId] = useState(topic.parent?.id ?? '');
  const [candidates, setCandidates] = useState<TopicSummary[]>();
  const [loadError, setLoadError] = useState<string>();
  const [error, setError] = useState<string>();

  useEffect(() => {
    let active = true;
    setCandidates(undefined);
    setLoadError(undefined);
    readOutline(client)
      .then((outline) => {
        if (active) setCandidates(summariesOf(entriesOf(outline.topics)));
      })
      .catch((cause: unknown) => {
        if (!active) return;
        setCandidates([]);
        setLoadError(messageOf(cause));
      });
    return () => {
      active = false;
    };
  }, [client, topic.id]);

  // The editor reloads the moved topic, so follow its new parent and refresh stale paths.
  useEffect(() => {
    setParentId(topic.parent?.id ?? '');
  }, [topic.parent?.id]);

  const options = (candidates ?? []).filter((candidate) => candidate.id !== topic.id);
  const parent = topic.parent;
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
      const result = await moveTopic(client, topic.id, target?.id ?? null);
      if (!result.applied) {
        setError(result.errors[0]?.message ?? 'Could not move the topic.');
        return;
      }
      await onMoved(target ?? null);
      const outline = await readOutline(client);
      setCandidates(summariesOf(entriesOf(outline.topics)));
    } catch (cause) {
      setError(messageOf(cause));
    }
  }

  return (
    <section className="editor-section" aria-label="Parent topic">
      <h3>Parent topic</h3>
      {loadError ? (
        <p className="knowledge-error" role="alert">
          Could not load parent topics: {loadError}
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
