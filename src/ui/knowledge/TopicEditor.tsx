import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { ChevronRight, Plus, X } from 'lucide-react';
import { PencilIcon } from '../PencilIcon.js';
import type { TopicProficiency, TopicSummary, WriteError } from '../../operations/types.js';
import { DeleteControl } from './DeleteControl.js';
import { MoveControl } from './MoveControl.js';
import { ProficiencyControl } from './ProficiencyControl.js';
import { TopicForm } from './TopicForm.js';
import { messageOf, parentPathOf, type TopicStore } from './topics.js';
import { useTopics } from './useTopics.js';
import './knowledge.css';

export interface TopicEditorProps {
  store: TopicStore;
  onSelectCommitment?: (id: string) => void;
  onClose: () => void;
}

interface WriteFailure {
  message: string;
  existing?: TopicSummary;
}

function hintFor(topic: TopicSummary): string {
  const parent = parentPathOf(topic.path);
  return parent === ''
    ? `${topic.name} also exists at the top level`
    : `${topic.name} also exists under ${parent}`;
}

export function TopicEditor({ store, onClose, onSelectCommitment }: TopicEditorProps) {
  const state = useTopics(store);
  const open = state.open;
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState('');
  const [renameError, setRenameError] = useState<WriteFailure>();
  const [adding, setAdding] = useState(false);
  const [proficiencyBusy, setProficiencyBusy] = useState(false);
  const [proficiencyError, setProficiencyError] = useState<string>();

  const summary = open === undefined ? undefined : store.summaryOf(open.id);
  const read = open?.read;
  const currentName = read?.item.name ?? summary?.name ?? '';
  const parentPath = summary === undefined ? '' : parentPathOf(summary.path);
  const elsewhere = useMemo(
    () =>
      read === undefined
        ? []
        : store.sameNameTopics(read.item.name, parentPath, read.item.id).elsewhere,
    [store, read, parentPath],
  );

  useEffect(() => {
    if (read !== undefined) setName(read.item.name);
  }, [read?.item.name]);

  function failureOf(
    failure: WriteError | undefined,
    attemptedName: string,
    targetParentPath: string,
    excludeId: string,
    fallback: string,
  ): WriteFailure {
    const message = failure?.message ?? fallback;
    if (failure?.code !== 'CONFLICT' || attemptedName.trim() === '') return { message };
    const matches = store.sameNameTopics(attemptedName, targetParentPath, excludeId);
    return { message, existing: matches.sameParent };
  }

  async function submitRename(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (read === undefined) return;
    const id = read.item.id;
    setRenameError(undefined);
    try {
      const result = await store.rename(name);
      if (!result.applied) {
        setRenameError(
          failureOf(result.errors[0], name, parentPath, id, 'Could not rename the topic.'),
        );
        return;
      }
      setName(store.getState().open?.read?.item.name ?? name);
      setRenaming(false);
    } catch (cause) {
      setRenameError({ message: messageOf(cause) });
    }
  }

  async function submitProficiency(proficiency: TopicProficiency | null) {
    if (read === undefined || proficiencyBusy) return;
    setProficiencyBusy(true);
    setProficiencyError(undefined);
    try {
      const result = await store.rate(proficiency);
      if (!result.applied) {
        setProficiencyError(result.errors[0]?.message ?? 'Could not save the rating.');
      }
    } catch (cause) {
      setProficiencyError(messageOf(cause));
    } finally {
      setProficiencyBusy(false);
    }
  }

  if (open === undefined) return null;

  const existing = renameError?.existing;

  return (
    <aside
      className="topic-editor library-detail"
      aria-labelledby="topic-editor-title"
      tabIndex={-1}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || adding) return;
        if (renaming) setRenaming(false);
        else onClose();
      }}
    >
      <header className="topic-head">
        <h2 id="topic-editor-title">{currentName}</h2>
        {read && (
          <button
            type="button"
            aria-label="Edit topic name"
            title="Edit topic name"
            aria-expanded={renaming}
            onClick={() => {
              setName(currentName);
              setRenameError(undefined);
              setRenaming(!renaming);
            }}
          >
            <PencilIcon />
          </button>
        )}
        <button type="button" aria-label="Close" title="Close" onClick={onClose}>
          <X size={18} aria-hidden="true" />
        </button>
      </header>

      {open.status === 'error' ? (
        <p className="knowledge-error" role="alert">
          Could not open this topic: {open.error}
        </p>
      ) : null}

      {read ? (
        <>
          <section className="editor-section" aria-label="Rename">
            {renaming && (
              <form className="field-row" onSubmit={submitRename}>
                <input
                  autoFocus
                  id="topic-name"
                  aria-label="Name"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                />
                <button type="submit" className="editor-action">
                  Rename
                </button>
              </form>
            )}
            {renaming && renameError ? (
              <div className="knowledge-error" role="alert">
                <p>{renameError.message}</p>
                {existing ? (
                  <button
                    type="button"
                    className="editor-link"
                    onClick={() => void store.openTopic(existing.id)}
                  >
                    Open {existing.name}
                  </button>
                ) : null}
              </div>
            ) : null}
            {elsewhere.length > 0 ? (
              <div className="editor-hints">
                {elsewhere.map((match) => (
                  <button
                    key={match.id}
                    type="button"
                    className="editor-link"
                    onClick={() => void store.openTopic(match.id)}
                  >
                    {hintFor(match)}
                  </button>
                ))}
              </div>
            ) : null}
          </section>

          <ProficiencyControl
            value={read.item.proficiency}
            busy={proficiencyBusy}
            error={proficiencyError}
            onChange={(value) => void submitProficiency(value)}
          />

          <MoveControl store={store} />

          <section className="editor-section" aria-label="Subtopics">
            <div className="subtopic-head">
              <h3>
                Subtopics <span>{read.item.children.length}</span>
              </h3>
              <button type="button" onClick={() => setAdding(true)}>
                <Plus size={15} aria-hidden="true" />
                Add subtopic
              </button>
            </div>
            {adding && (
              <TopicForm
                store={store}
                parent={open.id}
                onCancel={() => setAdding(false)}
                onCreated={(id) => {
                  setAdding(false);
                  void store.openTopic(id);
                }}
              />
            )}
            {read.item.children.map((child) => (
              <button
                key={child.id}
                type="button"
                className="topic-reference"
                aria-label={`View subtopic ${child.name}`}
                onClick={() => void store.openTopic(child.id)}
              >
                {child.name}
                <ChevronRight size={15} aria-hidden="true" />
              </button>
            ))}
          </section>
          {read.item.commitments.length > 0 && onSelectCommitment && (
            <section className="editor-section" aria-label="Commitments">
              <h3>Commitments</h3>
              {read.item.commitments.map((commitment) => (
                <button
                  key={commitment.id}
                  type="button"
                  className="topic-reference"
                  onClick={() => onSelectCommitment(commitment.id)}
                >
                  {commitment.title}
                  <ChevronRight size={15} aria-hidden="true" />
                </button>
              ))}
            </section>
          )}
          <DeleteControl store={store} />
        </>
      ) : open.status === 'error' ? null : (
        <p className="knowledge-muted">Loading...</p>
      )}
    </aside>
  );
}
