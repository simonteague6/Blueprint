import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import type { TopicSummary } from '../../operations/types.js';
import { KnowledgeGraph } from './KnowledgeGraph.js';
import { ProficiencyPill } from './ProficiencyPill.js';
import { TopicEditor } from './TopicEditor.js';
import type { KnowledgeClient } from './client.js';
import {
  addRootTopic,
  entriesOf,
  messageOf,
  moveTopic,
  readOutline,
  summariesOf,
  type TopicTreeEntry,
} from './store.js';
import './knowledge.css';

export function KnowledgeScreen({ client }: { client: KnowledgeClient }) {
  const [outline, setOutline] = useState<TopicTreeEntry[]>();
  const [loadError, setLoadError] = useState<string>();
  const [addError, setAddError] = useState<string>();
  const [newName, setNewName] = useState('');
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [selected, setSelected] = useState<TopicSummary>();
  const [view, setView] = useState<'outline' | 'graph'>('outline');
  const [hideUnreported, setHideUnreported] = useState(false);
  const [moveError, setMoveError] = useState<string>();
  const dragSource = useRef<string | undefined>(undefined);

  const summaries = useMemo(() => (outline === undefined ? [] : summariesOf(outline)), [outline]);
  const childrenByParent = useMemo(() => {
    const map = new Map<string | null, TopicSummary[]>();
    if (outline === undefined) return map;
    const byId = new Map(summaries.map((topic) => [topic.id, topic]));
    for (const entry of outline) {
      const summary = byId.get(entry.id);
      if (!summary) continue;
      const siblings = map.get(entry.parentId) ?? [];
      siblings.push(summary);
      map.set(entry.parentId, siblings);
    }
    return map;
  }, [outline, summaries]);
  const roots = childrenByParent.get(null) ?? [];

  async function loadOutline() {
    try {
      const read = await readOutline(client);
      setOutline(entriesOf(read.topics));
      setLoadError(undefined);
    } catch (cause) {
      setLoadError(messageOf(cause));
    }
  }

  useEffect(() => {
    void loadOutline();
  }, [client]);

  function toggle(topic: TopicSummary) {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(topic.id)) next.delete(topic.id);
      else next.add(topic.id);
      return next;
    });
  }

  async function refreshOutline(expandTopicId?: string) {
    setMoveError(undefined);
    await loadOutline();
    if (expandTopicId !== undefined) {
      setExpanded((current) => new Set(current).add(expandTopicId));
    }
  }

  async function moveTo(targetId: string | null) {
    const sourceId = dragSource.current;
    dragSource.current = undefined;
    if (sourceId === undefined || sourceId === targetId) return;
    setMoveError(undefined);
    try {
      const result = await moveTopic(client, sourceId, targetId);
      if (!result.applied) {
        setMoveError(result.errors[0]?.message ?? 'Could not move the topic.');
        return;
      }
      await refreshOutline(targetId ?? undefined);
    } catch (cause) {
      setMoveError(messageOf(cause));
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = newName.trim();
    if (name === '') return;
    try {
      const result = await addRootTopic(client, name);
      if (!result.applied) {
        setAddError(result.errors[0]?.message ?? 'Could not add the topic.');
        return;
      }
      setNewName('');
      setAddError(undefined);
      await refreshOutline();
    } catch (cause) {
      setAddError(messageOf(cause));
    }
  }

  return (
    <section className={`knowledge${selected ? ' editing' : ''}`} aria-label="Knowledge">
      <div className="knowledge-main">
        <h1>Knowledge</h1>

        <div className="knowledge-toolbar">
          <div className="knowledge-views" role="group" aria-label="View">
            <button
              type="button"
              aria-pressed={view === 'outline'}
              onClick={() => {
                setView('outline');
                setSelected(undefined);
              }}
            >
              Outline
            </button>
            <button
              type="button"
              aria-pressed={view === 'graph'}
              onClick={() => {
                setView('graph');
                setSelected(undefined);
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
            {loadError ? (
              <p className="knowledge-error" role="alert">
                Could not load topics: {loadError}
              </p>
            ) : null}
            {moveError ? (
              <p className="knowledge-error" role="alert">
                Could not move the topic: {moveError}
              </p>
            ) : null}

            {outline === undefined ? null : roots.length === 0 ? (
              <p className="knowledge-empty">No topics yet.</p>
            ) : (
              <ul className="outline">
                {roots.map((topic) => (
                  <TopicLine
                    key={topic.id}
                    topic={topic}
                    expanded={expanded}
                    childrenByParent={childrenByParent}
                    onToggle={toggle}
                    onSelect={setSelected}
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
          <KnowledgeGraph
            client={client}
            onChanged={refreshOutline}
            hideUnreported={hideUnreported}
          />
        )}
      </div>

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
  expanded: ReadonlySet<string>;
  childrenByParent: ReadonlyMap<string | null, TopicSummary[]>;
  onToggle: (topic: TopicSummary) => void;
  onSelect: (topic: TopicSummary) => void;
  onDragStart: (id: string) => void;
  onDrop: (targetId: string) => void;
}

function TopicLine({
  topic,
  expanded,
  childrenByParent,
  onToggle,
  onSelect,
  onDragStart,
  onDrop,
}: TopicLineProps) {
  const open = expanded.has(topic.id);
  const children = childrenByParent.get(topic.id) ?? [];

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
              childrenByParent={childrenByParent}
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
