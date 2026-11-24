import { useEffect, useRef, useState, type FormEvent } from 'react';
import type {
  TopicItem,
  TopicProficiency,
  TopicSummary,
  WriteError,
} from '../../operations/types.js';
import type { KnowledgeClient } from './client.js';
import { DeleteControl } from './DeleteControl.js';
import { MoveControl } from './MoveControl.js';
import { ProficiencyControl } from './ProficiencyControl.js';
import {
  addSubtopic,
  findSameNameTopics,
  parentPathOf,
  renameTopic,
  setProficiency,
} from './store.js';
import './knowledge.css';

export interface TopicEditorProps {
  client: KnowledgeClient;
  topic: TopicSummary;
  /** Topics currently shown in the outline, offered as move targets. */
  moveTopics: TopicSummary[];
  onClose: () => void;
  onChanged: (expandTopicId?: string) => Promise<void>;
  onOpenTopic: (topic: TopicSummary) => void;
}

interface LoadedTopic {
  item: TopicItem;
  token: string;
}

interface WriteFailure {
  message: string;
  existing?: TopicSummary;
}

function messageOf(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

function hintFor(topic: TopicSummary): string {
  const parent = parentPathOf(topic.path);
  return parent === ''
    ? `${topic.name} also exists at the top level`
    : `${topic.name} also exists under ${parent}`;
}

export function TopicEditor({
  client,
  topic,
  moveTopics,
  onClose,
  onChanged,
  onOpenTopic,
}: TopicEditorProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [loaded, setLoaded] = useState<LoadedTopic>();
  const [loadError, setLoadError] = useState<string>();
  const [name, setName] = useState(topic.name);
  const [renameError, setRenameError] = useState<WriteFailure>();
  const [elsewhere, setElsewhere] = useState<TopicSummary[]>([]);
  const [subtopicName, setSubtopicName] = useState('');
  const [subtopicError, setSubtopicError] = useState<WriteFailure>();
  const [parentPath, setParentPath] = useState(parentPathOf(topic.path));
  const [proficiencyBusy, setProficiencyBusy] = useState(false);
  const [proficiencyError, setProficiencyError] = useState<string>();

  const currentName = loaded?.item.name ?? topic.name;
  const currentPath = parentPath === '' ? currentName : `${parentPath}/${currentName}`;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (!dialog.open) dialog.showModal();
    return () => {
      if (dialog.open) dialog.close();
    };
  }, []);

  useEffect(() => {
    let active = true;
    setLoaded(undefined);
    setLoadError(undefined);
    setRenameError(undefined);
    setElsewhere([]);
    setName(topic.name);
    setParentPath(parentPathOf(topic.path));
    setSubtopicName('');
    setSubtopicError(undefined);
    setProficiencyBusy(false);
    setProficiencyError(undefined);
    client
      .getTopic(topic.id)
      .then((result) => {
        if (!active) return;
        if ('error' in result) {
          setLoadError(result.error.message);
          return;
        }
        setLoaded({ item: result.item, token: result.read_token });
        setName(result.item.name);
        suggestElsewhere(result.item.id, result.item.name)
          .then((matches) => {
            if (active) setElsewhere(matches);
          })
          .catch(() => {
            if (active) setElsewhere([]);
          });
      })
      .catch((cause: unknown) => {
        if (!active) return;
        setLoadError(messageOf(cause));
      });
    return () => {
      active = false;
    };
  }, [client, topic.id]);

  async function suggestElsewhere(id: string, topicName: string): Promise<TopicSummary[]> {
    const matches = await findSameNameTopics(client, topicName, parentPath, id);
    return matches.elsewhere;
  }

  async function reloadTopic(id: string, syncName: boolean) {
    const result = await client.getTopic(id);
    if ('error' in result) {
      setLoadError(result.error.message);
      return;
    }
    setLoaded({ item: result.item, token: result.read_token });
    if (!syncName) return;
    setName(result.item.name);
    try {
      setElsewhere(await suggestElsewhere(result.item.id, result.item.name));
    } catch {
      setElsewhere([]);
    }
  }

  async function failureOf(
    failure: WriteError | undefined,
    attemptedName: string,
    parentPath: string,
    excludeId: string,
    fallback: string,
  ): Promise<WriteFailure> {
    const message = failure?.message ?? fallback;
    if (failure?.code !== 'CONFLICT' || attemptedName.trim() === '') return { message };
    try {
      const matches = await findSameNameTopics(client, attemptedName, parentPath, excludeId);
      return { message, existing: matches.sameParent };
    } catch {
      return { message };
    }
  }

  async function submitRename(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!loaded) return;
    setRenameError(undefined);
    try {
      const result = await renameTopic(client, loaded.item.id, name, [loaded.token]);
      if (!result.applied) {
        setRenameError(
          await failureOf(
            result.errors[0],
            name,
            parentPath,
            loaded.item.id,
            'Could not rename the topic.',
          ),
        );
        return;
      }
      await onChanged();
      await reloadTopic(loaded.item.id, true);
    } catch (cause) {
      setRenameError({ message: messageOf(cause) });
    }
  }

  async function submitSubtopic(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!loaded) return;
    setSubtopicError(undefined);
    try {
      const result = await addSubtopic(client, loaded.item.id, subtopicName, [loaded.token]);
      if (!result.applied) {
        setSubtopicError(
          await failureOf(
            result.errors[0],
            subtopicName,
            currentPath,
            loaded.item.id,
            'Could not add the subtopic.',
          ),
        );
        return;
      }
      setSubtopicName('');
      await onChanged(loaded.item.id);
      await reloadTopic(loaded.item.id, false);
    } catch (cause) {
      setSubtopicError({ message: messageOf(cause) });
    }
  }

  async function submitProficiency(proficiency: TopicProficiency | null) {
    if (!loaded || proficiencyBusy) return;
    setProficiencyBusy(true);
    setProficiencyError(undefined);
    try {
      const result = await setProficiency(client, loaded.item.id, proficiency, [loaded.token]);
      if (!result.applied) {
        setProficiencyError(result.errors[0]?.message ?? 'Could not save the rating.');
        return;
      }
      await onChanged();
      await reloadTopic(loaded.item.id, false);
    } catch (cause) {
      setProficiencyError(messageOf(cause));
    } finally {
      setProficiencyBusy(false);
    }
  }

  const existing = renameError?.existing;
  const duplicate = subtopicError?.existing;

  return (
    <dialog
      ref={dialogRef}
      className="topic-editor"
      aria-labelledby="topic-editor-title"
      onCancel={onClose}
    >
      <h2 id="topic-editor-title">Edit {currentName}</h2>
      <p className="knowledge-muted">{parentPath === '' ? 'Top level' : `Under ${parentPath}`}</p>

      {loadError ? (
        <p className="knowledge-error" role="alert">
          Could not open this topic: {loadError}
        </p>
      ) : null}

      {loaded ? (
        <>
          <section className="editor-section" aria-label="Rename">
            <h3>Rename</h3>
            <form className="field-row" onSubmit={submitRename}>
              <label htmlFor="topic-name">Name</label>
              <input
                id="topic-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
              <button type="submit">Save name</button>
            </form>
            {renameError ? (
              <div className="knowledge-error" role="alert">
                <p>{renameError.message}</p>
                {existing ? (
                  <button
                    type="button"
                    className="editor-link"
                    onClick={() => onOpenTopic(existing)}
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
                    onClick={() => onOpenTopic(match)}
                  >
                    {hintFor(match)}
                  </button>
                ))}
              </div>
            ) : null}
          </section>

          <section className="editor-section" aria-label="Add subtopic">
            <h3>Add subtopic</h3>
            <form className="field-row" onSubmit={submitSubtopic}>
              <label htmlFor="new-subtopic">New subtopic</label>
              <input
                id="new-subtopic"
                value={subtopicName}
                onChange={(event) => setSubtopicName(event.target.value)}
              />
              <button type="submit">Add subtopic</button>
            </form>
            {subtopicError ? (
              <div className="knowledge-error" role="alert">
                <p>{subtopicError.message}</p>
                {duplicate ? (
                  <button
                    type="button"
                    className="editor-link"
                    onClick={() => onOpenTopic(duplicate)}
                  >
                    Open {duplicate.name}
                  </button>
                ) : null}
              </div>
            ) : null}
          </section>

          <ProficiencyControl
            value={loaded.item.proficiency}
            busy={proficiencyBusy}
            error={proficiencyError}
            onChange={(value) => void submitProficiency(value)}
          />

          <MoveControl
            client={client}
            topic={loaded.item}
            candidates={moveTopics}
            onMoved={async (parent) => {
              setParentPath(parent?.path ?? '');
              await onChanged(parent?.id);
              await reloadTopic(loaded.item.id, false);
            }}
          />

          <DeleteControl
            client={client}
            topic={loaded.item}
            onDeleted={async () => {
              onClose();
              await onChanged();
            }}
          />
        </>
      ) : loadError ? null : (
        <p className="knowledge-muted">Loading...</p>
      )}

      <footer className="editor-footer">
        <button type="button" onClick={onClose}>
          Close
        </button>
      </footer>
    </dialog>
  );
}
