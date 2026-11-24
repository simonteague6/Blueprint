import { useState } from 'react';
import type { TopicItem } from '../../operations/types.js';
import type { KnowledgeClient } from './client.js';
import { deleteBranch, readBranch, type BranchEvidence } from './store.js';
import './knowledge.css';

export interface DeleteControlProps {
  client: KnowledgeClient;
  topic: TopicItem;
  /** Runs after the branch is removed so the screen can close and refresh. */
  onDeleted: () => Promise<void>;
}

function confirmationOf(name: string, branch: BranchEvidence): string {
  const subtopics = Math.max(branch.topics.length - 1, 0);
  const rated = branch.topics.filter((topic) => topic.proficiency !== null).length;
  const lines = [
    `Delete ${name} and ${subtopics} ${subtopics === 1 ? 'subtopic' : 'subtopics'} (${rated} rated)?`,
  ];
  const linked = branch.commitments.length;
  if (linked > 0) {
    lines.push(
      '',
      linked === 1
        ? '1 commitment links to this branch. Its topic links are removed, and the commitment stays.'
        : `${linked} commitments link to this branch. Their topic links are removed, and the commitments stay.`,
    );
  }
  return lines.join('\n');
}

export function DeleteControl({ client, topic, onDeleted }: DeleteControlProps) {
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<string>();

  async function requestDelete() {
    if (busy) return;
    setBusy(true);
    setRefusal(undefined);
    try {
      const branch = await readBranch(client, topic.id);
      const name = branch.topics.find((item) => item.id === topic.id)?.name ?? topic.name;
      if (!window.confirm(confirmationOf(name, branch))) return;

      const result = await deleteBranch(client, topic.id, branch.readTokens);
      if (!result.applied) {
        setRefusal(result.errors[0]?.message ?? 'Could not delete the topic.');
        return;
      }
      await onDeleted();
    } catch (cause) {
      setRefusal(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="editor-section" aria-label="Delete">
      <h3>Delete</h3>
      <p className="knowledge-muted">
        Deleting removes this topic and its subtopics, along with their ratings.
      </p>
      <button
        type="button"
        className="delete-topic"
        disabled={busy}
        onClick={() => void requestDelete()}
      >
        Delete topic
      </button>
      {refusal ? (
        <div className="knowledge-error" role="alert">
          <p>{refusal}</p>
          <button type="button" className="editor-link" onClick={() => void requestDelete()}>
            Read again
          </button>
        </div>
      ) : null}
    </section>
  );
}
