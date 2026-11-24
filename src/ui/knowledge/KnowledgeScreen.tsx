import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { TopicSummary } from '../../operations/types.js';
import { KnowledgeGraph } from './KnowledgeGraph.js';
import { ProficiencyPill } from './ProficiencyPill.js';
import { TopicEditor } from './TopicEditor.js';
import { messageOf, type TopicStore } from './topics.js';
import { useTopics } from './useTopics.js';
import './knowledge.css';

export function KnowledgeScreen({ store }: { store: TopicStore }) {
  const state = useTopics(store);
  const [addError, setAddError] = useState<string>();
  const [newName, setNewName] = useState('');
  const [view, setView] = useState<'outline' | 'graph'>('outline');
  const [hideUnreported, setHideUnreported] = useState(false);
  const [moveError, setMoveError] = useState<string>();
  const dragSource = useRef<string | undefined>(undefined);

  useEffect(() => {
    void store.load();
  }, [store]);

  async function moveTo(targetId: string | null) {
    const sourceId = dragSource.current;
    dragSource.current = undefined;
    if (sourceId === undefined || sourceId === targetId) return;
    setMoveError(undefined);
    try {
      const result = await store.move(sourceId, targetId);
      if (!result.applied) {
        setMoveError(result.errors[0]?.message ?? 'Could not move the topic.');
      }
    } catch (cause) {
      setMoveError(messageOf(cause));
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = newName.trim();
    if (name === '') return;
    try {
      const result = await store.addRoot(name);
      if (!result.applied) {
        setAddError(result.errors[0]?.message ?? 'Could not add the topic.');
        return;
      }
      setNewName('');
      setAddError(undefined);
    } catch (cause) {
      setAddError(messageOf(cause));
    }
  }

  const roots = state.tree?.roots ?? [];

  return (
    <section className={`knowledge${state.open ? ' editing' : ''}`} aria-label="Knowledge">
      <div className="knowledge-main">
        <h1>Knowledge</h1>

        <div className="knowledge-toolbar">
          <div className="knowledge-views" role="group" aria-label="View">
            <button
              type="button"
              aria-pressed={view === 'outline'}
              onClick={() => {
                setView('outline');
                store.closeTopic();
              }}
            >
              Outline
            </button>
            <button
              type="button"
              aria-pressed={view === 'graph'}
              onClick={() => {
                setView('graph');
                store.closeTopic();
              }}
            >
              Graph
            </button>
          </div>

          {view === 'graph' ? (
            <label className="graph-toggle">
              <input
                type="checkbox"
                checked={hideUnreported}
                onChange={(event) => setHideUnreported(event.target.checked)}
              />
              Hide unreported
            </label>
          ) : null}
        </div>

        {view === 'outline' ? (
          <>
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
            {state.status === 'error' && state.error ? (
              <p className="knowledge-error" role="alert">
                Could not load topics: {state.error}
              </p>
            ) : null}
            {moveError ? (
              <p className="knowledge-error" role="alert">
                Could not move the topic: {moveError}
              </p>
            ) : null}

            {state.tree === undefined ? null : roots.length === 0 ? (
              <p className="knowledge-empty">No topics yet.</p>
            ) : (
              <ul className="outline">
                {roots.map((topic) => (
                  <TopicLine
                    key={topic.id}
                    topic={topic}
                    expanded={state.expanded}
                    childrenOf={store.childrenOf}
                    onToggle={(item) => store.toggleExpanded(item.id)}
                    onSelect={(item) => void store.openTopic(item.id)}
                    onDragStart={(id) => {
                      dragSource.current = id;
                    }}
                    onDrop={(targetId) => void moveTo(targetId)}
                  />
                ))}
              </ul>
            )}
          </>
        ) : (
          <KnowledgeGraph store={store} hideUnreported={hideUnreported} />
        )}
      </div>

      {state.open ? <TopicEditor store={store} onClose={() => store.closeTopic()} /> : null}
    </section>
  );
}

interface TopicLineProps {
  topic: TopicSummary;
  expanded: ReadonlySet<string>;
  childrenOf: (id: string) => TopicSummary[];
  onToggle: (topic: TopicSummary) => void;
  onSelect: (topic: TopicSummary) => void;
  onDragStart: (id: string) => void;
  onDrop: (targetId: string) => void;
}

function TopicLine({
  topic,
  expanded,
  childrenOf,
  onToggle,
  onSelect,
  onDragStart,
  onDrop,
}: TopicLineProps) {
  const open = expanded.has(topic.id);
  const children = childrenOf(topic.id);

  return (
    <li>
      <div
        className="trow"
        draggable
        onDragStart={(event) => {
          event.dataTransfer?.setData('text/plain', topic.id);
          onDragStart(topic.id);
        }}
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          onDrop(topic.id);
        }}
      >
        {topic.has_children ? (
          <button
            type="button"
            className="caret"
            aria-expanded={open}
            aria-label={`${open ? 'Collapse' : 'Expand'} ${topic.name}`}
            onClick={() => onToggle(topic)}
          >
            <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
              <path d="M3 1.5 7 5 3 8.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
            </svg>
          </button>
        ) : (
          <span className="caret-spacer" aria-hidden="true" />
        )}
        <button type="button" className="tname" onClick={() => onSelect(topic)}>
          {topic.name}
        </button>
        <ProficiencyPill proficiency={topic.proficiency} />
      </div>

      {open && children.length > 0 ? (
        <ul>
          {children.map((child) => (
            <TopicLine
              key={child.id}
              topic={child}
              expanded={expanded}
              childrenOf={childrenOf}
              onToggle={onToggle}
              onSelect={onSelect}
              onDragStart={onDragStart}
              onDrop={onDrop}
            />
          ))}
        </ul>
      ) : null}
    </li>
  );
}
