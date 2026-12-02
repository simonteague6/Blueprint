import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type {
  CommitmentState,
  CommitmentSummary,
  ResourceEvaluation,
  ResourceItem,
} from '../../operations/types.js';
import { resourceLabel } from '../labels.js';
import { PencilIcon } from '../PencilIcon.js';
import { AttachWorkForm } from './AttachWorkForm.js';
import { ChooseWorkForm } from './ChooseWorkForm.js';
import type { ResourcesClient } from './client.js';
import { EvaluationForm } from './EvaluationForm.js';
import { ResourceForm } from './ResourceForm.js';
import { createResourcesStore, type ResourceFields, type WorkFields } from './resources.js';
import { useResources } from './useResources.js';
import './resources.css';

const STATE_LABELS: Record<CommitmentState, string> = {
  planned: 'Planned',
  active: 'Active',
  paused: 'Paused',
  completed: 'Completed',
  dropped: 'Dropped',
};

const EVALUATION_FIELDS = [
  ['verdict', 'Verdict'],
  ['prerequisites', 'Prerequisites'],
  ['overlap', 'Overlap'],
  ['cost_time', 'Cost/time'],
] as const;

interface ResourcesScreenProps {
  client: ResourcesClient;
  /** Opens the shared commitment drawer from a resource's commitment references. */
  onSelectCommitment?: (commitmentId: string) => void;
}

type FormTarget = { kind: 'create' } | { kind: 'edit'; id: string };

type WorkTarget =
  | { kind: 'choose'; resourceId: string }
  | { kind: 'attach'; resourceId: string; commitments: CommitmentSummary[] };

/** A stored URL without a scheme opens with https; the stored value is never rewritten. */
function linkHref(url: string): string {
  return /^[a-z][a-z0-9+.-]*:/i.test(url) ? url : `https://${url}`;
}

/** The visible URL drops its query string and fragment; unparseable values stay as stored. */
function displayUrl(url: string): string {
  try {
    new URL(linkHref(url));
  } catch {
    return url;
  }
  const end = url.search(/[?#]/);
  return end === -1 ? url : url.slice(0, end);
}

function domainOf(url: string): string {
  try {
    return new URL(linkHref(url)).hostname;
  } catch {
    return url;
  }
}

function formatDate(date: string): string {
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${date}T00:00:00Z`));
}

/** The one confirmation, naming what the write removes and what it keeps. */
function deleteConfirmation(resource: ResourceItem): string {
  return `Delete "${resourceLabel(resource)}"? Its evaluation goes with it. Commitments using it are kept, with their other resource links.`;
}

export function ResourcesScreen({ client, onSelectCommitment }: ResourcesScreenProps) {
  const store = useMemo(() => createResourcesStore(client), [client]);
  const state = useResources(store);
  const [selectedId, setSelectedId] = useState<string>();
  const [form, setForm] = useState<FormTarget>();
  const [evaluationId, setEvaluationId] = useState<string>();
  const [workForm, setWorkForm] = useState<WorkTarget>();
  const [actionError, setActionError] = useState<string>();

  useEffect(() => {
    setSelectedId(undefined);
    setForm(undefined);
    setEvaluationId(undefined);
    setWorkForm(undefined);
    setActionError(undefined);
    void store.load();
  }, [store]);

  const resources = state.status === 'ready' ? state.resources : [];
  const selected = resources.find((resource) => resource.id === selectedId) ?? resources[0];
  const editing =
    form?.kind === 'edit' ? resources.find((resource) => resource.id === form.id) : undefined;
  const editorsOpen = form !== undefined || evaluationId !== undefined || workForm !== undefined;

  async function save(values: ResourceFields): Promise<string | undefined> {
    if (form?.kind === 'create') {
      const created = await store.create(values);
      if (typeof created === 'string') return created;
      setForm(undefined);
      setSelectedId(created.id);
      return undefined;
    }
    if (form?.kind === 'edit') {
      const message = await store.update(form.id, values);
      if (message === undefined) setForm(undefined);
      return message;
    }
    return undefined;
  }

  function chooseWork(resource: ResourceItem) {
    setForm(undefined);
    setEvaluationId(undefined);
    setActionError(undefined);
    setWorkForm({ kind: 'choose', resourceId: resource.id });
  }

  async function startAttach(resource: ResourceItem) {
    setActionError(undefined);
    const commitments = await store.listCommitments();
    if (typeof commitments === 'string') {
      setActionError(commitments);
      return;
    }
    setForm(undefined);
    setEvaluationId(undefined);
    setWorkForm({ kind: 'attach', resourceId: resource.id, commitments });
  }

  async function saveChosenWork(fields: WorkFields): Promise<string | undefined> {
    if (workForm?.kind !== 'choose') return undefined;
    const message = await store.chooseAsWork(workForm.resourceId, fields);
    if (message === undefined) setWorkForm(undefined);
    return message;
  }

  async function saveAttachment(
    commitmentId: string,
    role: 'main' | 'supporting',
  ): Promise<string | undefined> {
    if (workForm?.kind !== 'attach') return undefined;
    const message = await store.attachToCommitment(workForm.resourceId, commitmentId, role);
    if (message === undefined) setWorkForm(undefined);
    return message;
  }

  async function remove(resource: ResourceItem) {
    if (!window.confirm(deleteConfirmation(resource))) return;
    setActionError(undefined);

    const message = await store.remove(resource.id);
    if (message !== undefined) {
      setActionError(message);
      return;
    }

    setSelectedId(undefined);
    setForm(undefined);
    setEvaluationId(undefined);
  }

  async function saveEvaluation(
    id: string,
    evaluation: ResourceEvaluation,
  ): Promise<string | undefined> {
    const message = await store.saveEvaluation(id, evaluation);
    if (message === undefined) setEvaluationId(undefined);
    return message;
  }

  async function removeEvaluation(resource: ResourceItem) {
    setActionError(undefined);
    const message = await store.saveEvaluation(resource.id, null);
    if (message !== undefined) setActionError(message);
  }

  return (
    <section className="resources-screen" aria-label="Resources">
      <div className="resource-header">
        <h1>
          Resources <span className="resource-count">{resources.length}</span>
        </h1>
        {state.status === 'ready' && form === undefined ? (
          <button
            type="button"
            className="resource-add"
            onClick={() => {
              setEvaluationId(undefined);
              setWorkForm(undefined);
              setForm({ kind: 'create' });
            }}
          >
            Add resource
          </button>
        ) : null}
      </div>

      {form === undefined ? null : (
        <ResourceForm
          initial={
            editing === undefined
              ? undefined
              : { title: editing.title, url: editing.url, note: editing.note }
          }
          onSave={save}
          onCancel={() => setForm(undefined)}
        />
      )}

      {state.status === 'error' ? (
        <p className="resource-error" role="alert">
          Could not load resources: {state.error}
        </p>
      ) : null}

      {actionError === undefined ? null : (
        <p className="resource-error" role="alert">
          {actionError}
        </p>
      )}

      {state.status === 'ready' && resources.length === 0 ? (
        <p className="resource-empty">No resources saved yet.</p>
      ) : null}

      {state.status === 'ready' && resources.length > 0 ? (
        <div className="resources">
          <div className="resource-list" role="group" aria-label="Saved resources">
            {resources.map((resource) => (
              <button
                key={resource.id}
                type="button"
                className="resource-row"
                aria-pressed={resource.id === selected?.id}
                title={resourceLabel(resource)}
                onClick={() => {
                  setSelectedId(resource.id);
                  setEvaluationId(undefined);
                  setWorkForm(undefined);
                }}
              >
                <span className="resource-id">
                  <span className="resource-name">{resourceLabel(resource)}</span>
                  {resource.url === null ? null : (
                    <span className="resource-domain">{domainOf(resource.url)}</span>
                  )}
                </span>
                <span className="resource-side">
                  <span className="resource-saved">{formatDate(resource.saved_date)}</span>
                  <span
                    className={`resource-badge${resource.latest_evaluation === null ? '' : ' on'}`}
                  >
                    {resource.latest_evaluation === null ? 'Not evaluated' : 'Evaluated'}
                  </span>
                </span>
              </button>
            ))}
          </div>

          {selected === undefined ? null : (
            <ResourceDetail
              resource={selected}
              canEdit={!editorsOpen}
              onSelectCommitment={onSelectCommitment}
              onEdit={() => {
                setEvaluationId(undefined);
                setWorkForm(undefined);
                setForm({ kind: 'edit', id: selected.id });
              }}
              onDelete={() => void remove(selected)}
              onEditEvaluation={() => {
                setForm(undefined);
                setWorkForm(undefined);
                setEvaluationId(selected.id);
              }}
              onRemoveEvaluation={() => void removeEvaluation(selected)}
              onChooseWork={() => chooseWork(selected)}
              onAttachWork={() => void startAttach(selected)}
              workEditor={
                workForm?.resourceId !== selected.id ? undefined : workForm.kind === 'choose' ? (
                  <ChooseWorkForm
                    resourceLabel={resourceLabel(selected)}
                    onSave={saveChosenWork}
                    onCancel={() => setWorkForm(undefined)}
                  />
                ) : (
                  <AttachWorkForm
                    commitments={workForm.commitments}
                    onSave={saveAttachment}
                    onCancel={() => setWorkForm(undefined)}
                  />
                )
              }
              editor={
                evaluationId === selected.id ? (
                  <EvaluationForm
                    initial={selected.latest_evaluation ?? undefined}
                    onSave={(evaluation) => saveEvaluation(selected.id, evaluation)}
                    onCancel={() => setEvaluationId(undefined)}
                  />
                ) : undefined
              }
            />
          )}
        </div>
      ) : null}
    </section>
  );
}

function CommitmentReference({
  commitment,
  onSelect,
}: {
  commitment: ResourceItem['commitments'][number];
  onSelect?: (commitmentId: string) => void;
}) {
  const content = (
    <>
      <span className="resource-commitment-title" title={commitment.title}>
        {commitment.title}
      </span>
      <span className="resource-role">{commitment.role === 'main' ? 'Main' : 'Supporting'}</span>
      <span className={`resource-state ${commitment.state}`}>{STATE_LABELS[commitment.state]}</span>
    </>
  );

  if (onSelect === undefined) {
    return <span className="resource-commitment">{content}</span>;
  }

  return (
    <button
      type="button"
      className="resource-commitment resource-commitment-link"
      onClick={() => onSelect(commitment.id)}
    >
      {content}
    </button>
  );
}

interface ResourceDetailProps {
  resource: ResourceItem;
  canEdit: boolean;
  onSelectCommitment?: (commitmentId: string) => void;
  onEdit(): void;
  onDelete(): void;
  onEditEvaluation(): void;
  onRemoveEvaluation(): void;
  onChooseWork(): void;
  onAttachWork(): void;
  workEditor?: ReactNode;
  editor?: ReactNode;
}

function ResourceDetail({
  resource,
  canEdit,
  onSelectCommitment,
  onEdit,
  onDelete,
  onEditEvaluation,
  onRemoveEvaluation,
  onChooseWork,
  onAttachWork,
  workEditor,
  editor,
}: ResourceDetailProps) {
  return (
    <article className="resource-detail" aria-label={resourceLabel(resource)}>
      <div className="resource-detail-head">
        <h2>{resourceLabel(resource)}</h2>
        {canEdit ? (
          <div className="resource-detail-actions">
            <button
              type="button"
              className="resource-edit"
              aria-label="Edit resource"
              onClick={onEdit}
            >
              <PencilIcon />
            </button>
            <button
              type="button"
              className="resource-delete"
              aria-label="Delete resource"
              onClick={onDelete}
            >
              Delete
            </button>
          </div>
        ) : null}
      </div>
      {resource.url === null ? null : (
        <a
          className="resource-link"
          href={linkHref(resource.url)}
          title={resource.url}
          target="_blank"
          rel="noreferrer"
        >
          {displayUrl(resource.url)}
        </a>
      )}
      {resource.note === null ? null : <p className="resource-note">{resource.note}</p>}
      <p className="resource-saved-detail">Saved {formatDate(resource.saved_date)}</p>

      {canEdit ? (
        <div className="resource-work-actions">
          <button type="button" className="resource-work-choose" onClick={onChooseWork}>
            Make this a commitment
          </button>
          <button type="button" className="resource-work-attach" onClick={onAttachWork}>
            Add to an existing commitment
          </button>
        </div>
      ) : null}

      {workEditor}

      {resource.commitments.length === 0 ? null : (
        <div className="resource-commitments">
          <h3 className="resource-section-title">Commitments</h3>
          <ul>
            {resource.commitments.map((commitment) => (
              <li key={commitment.id}>
                <CommitmentReference commitment={commitment} onSelect={onSelectCommitment} />
              </li>
            ))}
          </ul>
        </div>
      )}

      {editor ?? (
        <>
          <div className="resource-eval-head">
            {resource.latest_evaluation === null ? (
              <p className="resource-eval-none">Not evaluated</p>
            ) : (
              <p className="resource-eval-date">
                Reviewed {formatDate(resource.latest_evaluation.review_date)}
              </p>
            )}
            {canEdit ? (
              <div className="resource-eval-actions">
                <button type="button" className="resource-eval-edit" onClick={onEditEvaluation}>
                  {resource.latest_evaluation === null ? 'Add evaluation' : 'Edit evaluation'}
                </button>
                {resource.latest_evaluation === null ? null : (
                  <button
                    type="button"
                    className="resource-eval-remove"
                    onClick={onRemoveEvaluation}
                  >
                    Remove evaluation
                  </button>
                )}
              </div>
            ) : null}
          </div>
          {resource.latest_evaluation === null ? null : (
            <Evaluation evaluation={resource.latest_evaluation} />
          )}
        </>
      )}
    </article>
  );
}

function Evaluation({ evaluation }: { evaluation: ResourceEvaluation }) {
  return (
    <dl className="resource-eval">
      {EVALUATION_FIELDS.map(([key, label]) => (
        <div className="resource-eval-row" key={key}>
          <dt>{label}</dt>
          <dd>{evaluation[key]}</dd>
        </div>
      ))}
      <div className="resource-eval-row">
        <dt>Inspected</dt>
        <dd>
          <ul className="resource-inspected">
            {evaluation.inspected.map((entry, index) => (
              <li key={`${entry.label}-${index}`}>
                <a href={linkHref(entry.url)} target="_blank" rel="noreferrer">
                  {entry.label}
                </a>
              </li>
            ))}
          </ul>
        </dd>
      </div>
      <div className="resource-eval-row">
        <dt>Not inspected</dt>
        <dd>{evaluation.not_inspected}</dd>
      </div>
      {evaluation.revisit === null ? null : (
        <div className="resource-eval-row">
          <dt>Revisit</dt>
          <dd>{evaluation.revisit}</dd>
        </div>
      )}
    </dl>
  );
}
