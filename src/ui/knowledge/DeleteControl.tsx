import { useState } from 'react';
import { messageOf, type TopicStore } from './topics.js';
import { useTopics } from './useTopics.js';
import './knowledge.css';

export interface DeleteControlProps {
  store: TopicStore;
}

type Branch = NonNullable<ReturnType<TopicStore['branchOf']>>;

function confirmationOf(name: string, branch: Branch): string {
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

export function DeleteControl({ store }: DeleteControlProps) {
  const state = useTopics(store);
  const open = state.open;
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<string>();

  if (open?.read === undefined) return null;

  async function requestDelete(fresh = false) {
    if (busy || open === undefined) return;
    setBusy(true);
    setRefusal(undefined);
    try {
      if (fresh) await store.load();
      const branch = store.branchOf(open.id);
      if (branch === undefined) {
        setRefusal('Could not read this branch. Read the topic tree again.');
        return;
      }
      const name =
        branch.topics.find((topic) => topic.id === open.id)?.name ?? open.read?.item.name ?? '';
      if (!window.confirm(confirmationOf(name, branch))) return;

      const result = await store.deleteBranch();
      if (!result.applied) {
        setRefusal(result.errors[0]?.message ?? 'Could not delete the topic.');
      }
    } catch (cause) {
      setRefusal(messageOf(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="editor-section" aria-label="Delete">
      <button
        type="button"
        className="delete-topic"
        disabled={busy}
        onClick={() => void requestDelete()}
      >
        Delete topic and subtopics
      </button>
      {refusal ? (
        <div className="knowledge-error" role="alert">
          <p>{refusal}</p>
          <button type="button" className="editor-link" onClick={() => void requestDelete(true)}>
            Read again
          </button>
        </div>
      ) : null}
    </section>
  );
}
