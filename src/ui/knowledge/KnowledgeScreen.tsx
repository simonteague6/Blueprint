import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { TopicSummary } from '../../operations/types.js';
import { ProficiencyPill } from './ProficiencyPill.js';
import { TopicEditor } from './TopicEditor.js';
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
  const [selected, setSelected] = useState<TopicSummary>();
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

  async function loadChildren(topicId: string) {
    try {
      const read = await readTopics(client, { parent_id: topicId });
      readTokens.current.add(read.read_token);
      setExpanded((current) => {
        const next = { ...current };
        if (read.items.length === 0) delete next[topicId];
        else next[topicId] = read.items;
        return next;
      });
    } catch (cause) {
      setExpanded((current) => {
        const next = { ...current };
        delete next[topicId];
        return next;
      });
      setLoadError(cause instanceof Error ? cause.message : String(cause));
    }
  }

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
    await loadChildren(topic.id);
  }

  async function refreshOutline(expandTopicId?: string) {
    const openIds = Object.entries(expanded)
      .filter(([, value]) => Array.isArray(value))
      .map(([id]) => id);
    if (expandTopicId !== undefined && !openIds.includes(expandTopicId)) {
      openIds.push(expandTopicId);
    }
    await loadRoots();
    await Promise.all(openIds.map((id) => loadChildren(id)));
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

      <form className="field-row" onSubmit={submit}>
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
            <TopicLine
              key={topic.id}
              topic={topic}
              expanded={expanded}
              onToggle={toggle}
              onSelect={setSelected}
            />
          ))}
        </ul>
      )}

      {selected ? (
        <TopicEditor
          client={client}
          topic={selected}
          onChanged={refreshOutline}
          onClose={() => setSelected(undefined)}
          onOpenTopic={setSelected}
        />
      ) : null}
    </section>
  );
}

interface TopicLineProps {
  topic: TopicSummary;
  expanded: Record<string, Expanded>;
  onToggle: (topic: TopicSummary) => Promise<void>;
  onSelect: (topic: TopicSummary) => void;
}

function TopicLine({ topic, expanded, onToggle, onSelect }: TopicLineProps) {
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
        <button type="button" className="tname" onClick={() => onSelect(topic)}>
          {topic.name}
        </button>
        <ProficiencyPill proficiency={topic.proficiency} />
      </div>

      {open ? (
        <ul>
          {state.map((child) => (
            <TopicLine
              key={child.id}
              topic={child}
              expanded={expanded}
              onToggle={onToggle}
              onSelect={onSelect}
            />
          ))}
        </ul>
      ) : null}
    </li>
  );
}
