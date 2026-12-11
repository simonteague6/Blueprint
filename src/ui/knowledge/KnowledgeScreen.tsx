import { useEffect, useRef, useState } from 'react';
import { ListTree, Network, Plus, Search } from 'lucide-react';
import type { TopicSummary } from '../../operations/types.js';
import { KnowledgeGraph } from './KnowledgeGraph.js';
import { ProficiencyPill } from './ProficiencyPill.js';
import { TopicEditor } from './TopicEditor.js';
import { TopicForm } from './TopicForm.js';
import { messageOf, type TopicStore } from './topics.js';
import { useTopics } from './useTopics.js';
import './knowledge.css';

interface KnowledgeScreenProps {
  store: TopicStore;
  onSelectCommitment?: (id: string) => void;
}

export function KnowledgeScreen({ store, onSelectCommitment }: KnowledgeScreenProps) {
  const state = useTopics(store);
  const [adding, setAdding] = useState(false);
  const outline = useRef<HTMLUListElement>(null);
  const initial = useRef(true);
  const [query, setQuery] = useState('');
  const [view, setView] = useState<'outline' | 'graph'>('outline');
  const [hideUnreported, setHideUnreported] = useState(false);
  const [moveError, setMoveError] = useState<string>();
  const dragSource = useRef<string | undefined>(undefined);

  useEffect(() => {
    void store.load();
  }, [store]);

  useEffect(() => {
    if (!state.tree || view !== 'outline' || !initial.current) return;
    initial.current = false;
    const linked = new URLSearchParams(location.search).get('topic');
    const id = linked && state.tree.byId.has(linked) ? linked : state.tree.roots[0]?.id;
    if (id) void store.openTopic(id);
  }, [state.tree, view, store]);

  useEffect(() => {
    outline.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [state.open?.id, query, view]);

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

  const roots = state.tree?.roots ?? [];
  function matching(text: string) {
    const term = text.trim().toLowerCase();
    return term
      ? store.allSummaries().filter((topic) => topic.name.toLowerCase().includes(term))
      : roots;
  }
  const matches = matching(query);
  function searchTopics(text: string) {
    setQuery(text);
    if (!text.trim() && state.open) return;
    const results = matching(text);
    if (!results.length) store.closeTopic();
    else if (!results.some((topic) => topic.id === state.open?.id))
      void store.openTopic(results[0].id);
  }

  return (
    <section className="knowledge collection" aria-label="Knowledge">
      <header className="knowledge-toolbar">
        <h1>
          Knowledge <span>{state.tree?.byId.size ?? 0}</span>
        </h1>
        <div className="knowledge-views segmented" role="group" aria-label="View">
          <button
            type="button"
            aria-pressed={view === 'outline'}
            onClick={() => {
              setView('outline');
              if (!state.open && matches[0]) void store.openTopic(matches[0].id);
            }}
          >
            <ListTree size={16} aria-hidden="true" />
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
            <Network size={16} aria-hidden="true" />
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
        <button type="button" className="primary-action" onClick={() => setAdding(true)}>
          <Plus size={16} aria-hidden="true" />
          Add topic
        </button>
      </header>
      {adding && (
        <TopicForm
          store={store}
          onCancel={() => setAdding(false)}
          onCreated={(id) => {
            setAdding(false);
            setQuery('');
            void store.openTopic(id);
          }}
        />
      )}

      <div className={view === 'graph' ? 'topic-map' : 'library'}>
        {view === 'outline' ? (
          <div className="library-browser">
            <label className="search-box">
              <Search size={17} aria-hidden="true" />
              <input
                type="search"
                aria-label="Search topics"
                placeholder="Search topics"
                value={query}
                onChange={(event) => searchTopics(event.target.value)}
              />
            </label>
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
            ) : !matches.length ? (
              <p role="status" className="knowledge-empty">
                No topics match your search.
              </p>
            ) : (
              <ul className="outline library-list" ref={outline} aria-label="Topics">
                {query.trim()
                  ? matches.map((topic) => (
                      <li key={topic.id}>
                        <button
                          type="button"
                          className="trow topic-result"
                          aria-current={topic.id === state.open?.id || undefined}
                          onClick={() => void store.openTopic(topic.id)}
                        >
                          <span>{topic.path}</span>
                          <ProficiencyPill proficiency={topic.proficiency} />
                        </button>
                      </li>
                    ))
                  : roots.map((topic) => (
                      <TopicLine
                        key={topic.id}
                        topic={topic}
                        expanded={state.expanded}
                        selectedId={state.open?.id}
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
          </div>
        ) : (
          <KnowledgeGraph store={store} hideUnreported={hideUnreported} />
        )}
        {state.open ? (
          <TopicEditor
            key={state.open.id}
            store={store}
            onSelectCommitment={onSelectCommitment}
            onClose={() => store.closeTopic()}
          />
        ) : null}
      </div>
    </section>
  );
}

interface TopicLineProps {
  selectedId?: string;
  topic: TopicSummary;
  expanded: ReadonlySet<string>;
  childrenOf: (id: string) => TopicSummary[];
  onToggle: (topic: TopicSummary) => void;
  onSelect: (topic: TopicSummary) => void;
  onDragStart: (id: string) => void;
  onDrop: (targetId: string) => void;
}

function TopicLine({
  selectedId,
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
        <button
          type="button"
          className="tname"
          aria-current={topic.id === selectedId || undefined}
          onClick={() => onSelect(topic)}
        >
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
              selectedId={selectedId}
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
