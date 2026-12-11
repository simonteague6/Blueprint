import { useState, type FormEvent } from 'react';
import { EditorForm } from '../EditorForm.js';
import { messageOf, type TopicStore } from './topics.js';

interface TopicFormProps {
  store: TopicStore;
  parent?: string;
  onCreated(id: string): void;
  onCancel(): void;
}

export function TopicForm({ store, parent, onCreated, onCancel }: TopicFormProps) {
  const [name, setName] = useState('');
  const [parentId, setParentId] = useState(parent ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [duplicate, setDuplicate] = useState<string>();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setDuplicate(undefined);
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Name is required.');
      return;
    }
    setBusy(true);
    try {
      const result = parentId
        ? await store.addSubtopic(trimmed, parentId)
        : await store.addRoot(trimmed);
      if (result.applied) {
        onCreated(result.results[0].id);
        return;
      }
      const failure = result.errors[0];
      setError(failure?.message ?? 'Could not add the topic.');
      if (failure?.code === 'CONFLICT') {
        const path = store.summaryOf(parentId)?.path ?? '';
        setDuplicate(store.sameNameTopics(trimmed, path, '').sameParent?.id);
      }
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <EditorForm
      title={parent ? 'Add subtopic' : 'Add topic'}
      onSubmit={submit}
      onCancel={onCancel}
      busy={busy}
    >
      <label className="editor-field">
        Name
        <input
          value={name}
          maxLength={100}
          onChange={(event) => {
            setName(event.target.value);
            setError(undefined);
          }}
        />
      </label>
      <label className="editor-field">
        Parent topic
        <select
          value={parentId}
          onChange={(event) => {
            setParentId(event.target.value);
            setError(undefined);
          }}
        >
          <option value="">Top level</option>
          {store.allSummaries().map((topic) => (
            <option key={topic.id} value={topic.id}>
              {topic.path}
            </option>
          ))}
        </select>
      </label>
      {error && (
        <div role="alert" className="knowledge-error">
          <p>{error}</p>
          {duplicate && (
            <button type="button" className="editor-link" onClick={() => onCreated(duplicate)}>
              Open {store.summaryOf(duplicate)?.name}
            </button>
          )}
        </div>
      )}
    </EditorForm>
  );
}
