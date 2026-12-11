import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ArrowUpRight, Plus, Search, Trash2 } from 'lucide-react';
import type {
  CommitmentSummary,
  ResourceEvaluation,
  ResourceItem,
} from '../../operations/types.js';
import { COMMITMENT_STATE_LABELS, resourceLabel } from '../labels.js';
import { formatShortDate } from '../periods/dates.js';
import { domainOf, linkHref } from './links.js';
import { PencilIcon } from '../PencilIcon.js';
import { AttachWorkForm } from './AttachWorkForm.js';
import { ChooseWorkForm } from './ChooseWorkForm.js';
import type { ResourcesClient } from './client.js';
import { EvaluationForm } from './EvaluationForm.js';
import { ResourceForm } from './ResourceForm.js';
import { createResourcesStore, type ResourceFields, type WorkFields } from './resources.js';
import { useResources } from './useResources.js';
import './resources.css';

const EVALUATION_FIELDS = [
  ['verdict', 'Verdict'],
  ['prerequisites', 'Prerequisites'],
  ['overlap', 'Overlap'],
  ['cost_time', 'Cost/time'],
] as const;

interface ResourcesScreenProps {
  client: ResourcesClient;
  dataVersion?: number;
  /** Opens the shared commitment drawer from a resource's commitment references. */
  onSelectCommitment?: (commitmentId: string) => void;
}

type FormTarget = { kind: 'create' } | { kind: 'edit'; id: string };

type WorkTarget =
  | { kind: 'choose'; resourceId: string }
  | { kind: 'attach'; resourceId: string; commitments: CommitmentSummary[] };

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

/** The one confirmation, naming what the write removes and what it keeps. */
function deleteConfirmation(resource: ResourceItem): string {
  return `Delete "${resourceLabel(resource)}"? Its evaluation goes with it. Commitments using it are kept, with their other resource links.`;
}

export function ResourcesScreen({ client, onSelectCommitment, dataVersion }: ResourcesScreenProps) {
  const store = useMemo(() => createResourcesStore(client), [client]);
  const state = useResources(store);
  const [selectedId, setSelectedId] = useState<string>();
  const [form, setForm] = useState<FormTarget>();
  const [evaluationId, setEvaluationId] = useState<string>();
  const [workForm, setWorkForm] = useState<WorkTarget>();
  const [actionError, setActionError] = useState<string>();
  const [query, setQuery] = useState('');
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setSelectedId(new URLSearchParams(location.search).get('resource') ?? undefined);
    setQuery('');
    setForm(undefined);
    setEvaluationId(undefined);
    setWorkForm(undefined);
    setActionError(undefined);
  }, [store]);

  useEffect(() => {
    void store.load();
  }, [store, dataVersion]);

  const resources = state.status === 'ready' ? state.resources : [];
  const search = query.trim().toLowerCase();
  const matches = search
    ? resources.filter((resource) =>
        [resource.title, resource.url, resource.note].some((value) =>
          value?.toLowerCase().includes(search),
        ),
      )
    : resources;
  const selected = matches.find((resource) => resource.id === selectedId) ?? matches[0];
  useEffect(() => {
    const row = list.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (row && selectedId === selected?.id) row.scrollIntoView({ block: 'nearest' });
  }, [selectedId, selected?.id]);
  const editing =
    form?.kind === 'edit' ? resources.find((resource) => resource.id === form.id) : undefined;

  async function save(values: ResourceFields): Promise<string | undefined> {
    if (form?.kind === 'create') {
      const created = await store.create(values);
      if (typeof created === 'string') return created;
      setForm(undefined);
      setQuery('');
      setSelectedId(created.id);
      return undefined;
    }
    if (form?.kind === 'edit') {
      const message = await store.update(form.id, values);
      if (message === undefined) {
        setForm(undefined);
        setQuery('');
        setSelectedId(form.id);
      }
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
    <section className="resources-screen collection" aria-label="Resources">
      <header>
        <h1>
          Resources <span className="resource-count">{resources.length}</span>
        </h1>
        {state.status === 'ready' ? (
          <button
            type="button"
            className="resource-add primary-action"
            onClick={() => {
              setEvaluationId(undefined);
              setWorkForm(undefined);
              setForm({ kind: 'create' });
            }}
          >
            <Plus size={16} aria-hidden="true" />
            Add resource
          </button>
        ) : null}
      </header>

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
        <div className="resources library">
          <div className="library-browser">
            <label className="search-box">
              <Search size={17} aria-hidden="true" />
              <input
                type="search"
                aria-label="Search resources"
                placeholder="Search resources"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>
            <div
              ref={list}
              className="resource-list library-list"
              role="group"
              aria-label="Saved resources"
            >
              {matches.length === 0 && (
                <p role="status" className="resource-empty">
                  No resources match your search.
                </p>
              )}
              {matches.map((resource) => (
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
                    <span className="resource-saved">{formatShortDate(resource.saved_date)}</span>
                    <span
                      className={`resource-badge${resource.latest_evaluation === null ? '' : ' on'}`}
                    >
                      {resource.latest_evaluation === null ? 'Not evaluated' : 'Evaluated'}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          </div>

          {selected === undefined ? null : (
            <ResourceDetail
              key={selected.id}
              resource={selected}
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
      <span className={`resource-state state ${commitment.state}`}>
        {COMMITMENT_STATE_LABELS[commitment.state]}
      </span>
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
    <article className="resource-detail library-detail" aria-label={resourceLabel(resource)}>
      <div className="resource-detail-head">
        <h2>{resourceLabel(resource)}</h2>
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
            title="Delete resource"
            onClick={onDelete}
          >
            <Trash2 size={16} aria-hidden="true" />
          </button>
        </div>
      </div>
      {resource.url === null ? null : (
        <a
          className="resource-link"
          href={linkHref(resource.url)}
          title={resource.url}
          target="_blank"
          rel="noreferrer"
        >
          {displayUrl(resource.url)} <ArrowUpRight size={14} aria-hidden="true" />
        </a>
      )}
      {resource.note === null ? null : <p className="resource-note">{resource.note}</p>}
      <p className="resource-saved-detail">Saved {formatShortDate(resource.saved_date)}</p>

      <div className="resource-work-actions">
        <button type="button" className="resource-work-choose" onClick={onChooseWork}>
          Make this a commitment
        </button>
        <button type="button" className="resource-work-attach" onClick={onAttachWork}>
          Add to an existing commitment
        </button>
      </div>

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

      {editor}
      <div className="resource-eval-head">
        {resource.latest_evaluation === null ? (
          <p className="resource-eval-none">Not evaluated</p>
        ) : (
          <p className="resource-eval-date">
            Reviewed {formatShortDate(resource.latest_evaluation.review_date)}
          </p>
        )}
        <div className="resource-eval-actions">
          <button type="button" className="resource-eval-edit" onClick={onEditEvaluation}>
            {resource.latest_evaluation === null ? 'Add evaluation' : 'Edit evaluation'}
          </button>
          {resource.latest_evaluation === null ? null : (
            <button type="button" className="resource-eval-remove" onClick={onRemoveEvaluation}>
              Remove evaluation
            </button>
          )}
        </div>
      </div>
      {resource.latest_evaluation === null ? null : (
        <Evaluation evaluation={resource.latest_evaluation} />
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
