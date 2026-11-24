import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { TopicSummary } from '../../operations/types.js';
import { ProficiencyPill } from './ProficiencyPill.js';
import type { KnowledgeClient } from './client.js';
import { addRootTopic, readTopics } from './store.js';
import './knowledge.css';

type Expanded = 'loading' | TopicSummary[];

export function KnowledgeScreen({ client }: { client: KnowledgeClient }) {
  const [roots, setRoots] = useState<TopicSummary[]>();
  const [loadError, setLoadError] = useState<string>();
  const [addError, setAddError] = useState<string>();
  const [newName, setNewName] = useState('');
  const [expanded, setExpanded] = useState<Record<string, Expanded>>({});
  const readTokens = useRef(new Set<string>());

  async function loadRoots() {
    try {
      const read = await readTopics(client);
      readTokens.current.add(read.read_token);
      setRoots(read.items);
      setLoadError(undefined);
    } catch (cause) {
      setLoadError(cause instanceof Error ? cause.message : String(cause));
    }
  }

  useEffect(() => {
    void loadRoots();
  }, [client]);

  async function toggle(topic: TopicSummary) {
    if (expanded[topic.id] !== undefined) {
      setExpanded((current) => {
        const next = { ...current };
        delete next[topic.id];
        return next;
      });
      return;
    }

    setExpanded((current) => ({ ...current, [topic.id]: 'loading' }));
    try {
      const read = await readTopics(client, { parent_id: topic.id });
      readTokens.current.add(read.read_token);
      setExpanded((current) => {
        const next = { ...current };
        if (read.items.length === 0) delete next[topic.id];
        else next[topic.id] = read.items;
        return next;
      });
    } catch (cause) {
      setExpanded((current) => {
        const next = { ...current };
        delete next[topic.id];
        return next;
      });
      setLoadError(cause instanceof Error ? cause.message : String(cause));
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = newName.trim();
    if (name === '') return;
    try {
      const result = await addRootTopic(client, name, [...readTokens.current]);
      if (!result.applied) {
        setAddError(result.errors[0]?.message ?? 'Could not add the topic.');
        return;
      }
      setNewName('');
      setAddError(undefined);
      await loadRoots();
    } catch (cause) {
      setAddError(cause instanceof Error ? cause.message : String(cause));
    }
  }

  return (
    <section className="knowledge" aria-label="Knowledge">
      <h1>Knowledge</h1>

      <form className="add-topic" onSubmit={submit}>
        <label htmlFor="new-topic">New topic</label>
        <input
          id="new-topic"
          value={newName}
          onChange={(event) => setNewName(event.target.value)}
        />
        <button type="submit">Add topic</button>
      </form>

      {addError ? (
        <p className="knowledge-error" role="alert">
          {addError}
        </p>
      ) : null}
      {loadError ? (
        <p className="knowledge-error" role="alert">
          Could not load topics: {loadError}
        </p>
      ) : null}

      {roots === undefined ? null : roots.length === 0 ? (
        <p className="knowledge-empty">No topics yet.</p>
      ) : (
        <ul className="outline">
          {roots.map((topic) => (
            <TopicLine key={topic.id} topic={topic} expanded={expanded} onToggle={toggle} />
          ))}
        </ul>
      )}
    </section>
  );
}

interface TopicLineProps {
  topic: TopicSummary;
  expanded: Record<string, Expanded>;
  onToggle: (topic: TopicSummary) => Promise<void>;
}

function TopicLine({ topic, expanded, onToggle }: TopicLineProps) {
  const state = expanded[topic.id];
  const open = Array.isArray(state);

  return (
    <li>
      <div className="trow">
        <button
          type="button"
          className="caret"
          aria-expanded={open}
          aria-label={`${open ? 'Collapse' : 'Expand'} ${topic.name}`}
          onClick={() => void onToggle(topic)}
        >
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
            <path d="M3 1.5 7 5 3 8.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
          </svg>
        </button>
        <span className="tname">{topic.name}</span>
        <ProficiencyPill proficiency={topic.proficiency} />
      </div>

      {open ? (
        <ul>
          {state.map((child) => (
            <TopicLine key={child.id} topic={child} expanded={expanded} onToggle={onToggle} />
          ))}
        </ul>
      ) : null}
    </li>
  );
}
