import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import type { TopicProficiency, TopicSummary, WriteError } from '../../operations/types.js';
import { DeleteControl } from './DeleteControl.js';
import { MoveControl } from './MoveControl.js';
import { ProficiencyControl } from './ProficiencyControl.js';
import { messageOf, parentPathOf, type TopicStore } from './topics.js';
import { useTopics } from './useTopics.js';
import './knowledge.css';

export interface TopicEditorProps {
  store: TopicStore;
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

export function TopicEditor({ store, onClose }: TopicEditorProps) {
  const state = useTopics(store);
  const open = state.open;
  const panelRef = useRef<HTMLElement>(null);
  const [name, setName] = useState('');
  const [renameError, setRenameError] = useState<WriteFailure>();
  const [subtopicName, setSubtopicName] = useState('');
  const [subtopicError, setSubtopicError] = useState<WriteFailure>();
  const [proficiencyBusy, setProficiencyBusy] = useState(false);
  const [proficiencyError, setProficiencyError] = useState<string>();

  const summary = open === undefined ? undefined : store.summaryOf(open.id);
  const read = open?.read;
  const currentName = read?.item.name ?? summary?.name ?? '';
  const parentPath = summary === undefined ? '' : parentPathOf(summary.path);
  const currentPath = parentPath === '' ? currentName : `${parentPath}/${currentName}`;
  const elsewhere = useMemo(
    () =>
      read === undefined
        ? []
        : store.sameNameTopics(read.item.name, parentPath, read.item.id).elsewhere,
    [store, read, parentPath],
  );

  useEffect(() => {
    panelRef.current?.focus();
  }, []);

  useEffect(() => {
    setName(open?.read?.item.name ?? summary?.name ?? '');
    setRenameError(undefined);
    setSubtopicName('');
    setSubtopicError(undefined);
    setProficiencyBusy(false);
    setProficiencyError(undefined);
  }, [open?.id]);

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
    } catch (cause) {
      setRenameError({ message: messageOf(cause) });
    }
  }

  async function submitSubtopic(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (read === undefined) return;
    const id = read.item.id;
    setSubtopicError(undefined);
    try {
      const result = await store.addSubtopic(subtopicName);
      if (!result.applied) {
        setSubtopicError(
          failureOf(result.errors[0], subtopicName, currentPath, id, 'Could not add the subtopic.'),
        );
        return;
      }
      setSubtopicName('');
    } catch (cause) {
      setSubtopicError({ message: messageOf(cause) });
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
  const duplicate = subtopicError?.existing;

  return (
    <aside
      ref={panelRef}
      className="topic-editor"
      aria-labelledby="topic-editor-title"
      tabIndex={-1}
      onKeyDown={(event) => {
        if (event.key === 'Escape') onClose();
      }}
    >
      <h2 id="topic-editor-title">{currentName}</h2>

      {open.status === 'error' ? (
        <p className="knowledge-error" role="alert">
          Could not open this topic: {open.error}
        </p>
      ) : null}

      {read ? (
        <>
          <section className="editor-section" aria-label="Rename">
            <form className="field-row" onSubmit={submitRename}>
              <input
                id="topic-name"
                aria-label="Name"
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
              <button type="submit" className="editor-action">
                Rename
              </button>
            </form>
            {renameError ? (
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

          <section className="editor-section" aria-label="Add subtopic">
            <form className="field-row" onSubmit={submitSubtopic}>
              <input
                id="new-subtopic"
                aria-label="New subtopic"
                value={subtopicName}
                onChange={(event) => setSubtopicName(event.target.value)}
              />
              <button type="submit" className="editor-action">
                Add subtopic
              </button>
            </form>
            {subtopicError ? (
              <div className="knowledge-error" role="alert">
                <p>{subtopicError.message}</p>
                {duplicate ? (
                  <button
                    type="button"
                    className="editor-link"
                    onClick={() => void store.openTopic(duplicate.id)}
                  >
                    Open {duplicate.name}
                  </button>
                ) : null}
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

          <DeleteControl store={store} />
        </>
      ) : open.status === 'error' ? null : (
        <p className="knowledge-muted">Loading...</p>
      )}

      <footer className="editor-footer">
        <button type="button" onClick={onClose}>
          Close
        </button>
      </footer>
    </aside>
  );
}
