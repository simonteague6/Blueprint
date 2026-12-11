import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { X } from 'lucide-react';
import { CommitmentLinks } from '../CommitmentLinks.js';
import { formatShortDate } from '../periods/dates.js';
import {
  COMMITMENT_STATES,
  type CommitmentItem,
  type CommitmentState,
  type GoalSummary,
  type PeriodSummary,
  type ResourceSummary,
} from '../../operations/types.js';
import {
  COMMITMENT_STATE_LABELS,
  COMMITMENT_TYPE_LABELS,
  COMMITMENT_WORKLOAD_LABELS,
} from '../labels.js';
import {
  CommitmentForm,
  type CommitmentSaveResult,
  type CommitmentValues,
} from '../commitments/CommitmentForm.js';
import { createHttpCommitmentsClient } from '../commitments/client.js';
import { formatCredits } from '../commitments/credits.js';
import { PencilIcon } from '../PencilIcon.js';
import { useEscape } from '../useEscape.js';
import { createCommitmentDrawerStore } from './drawer.js';
import './drawer.css';

export interface CommitmentDrawerApi {
  /** Opens any commitment by ID; every screen uses this one entry point. */
  open(commitmentId: string): void;
  /** Opens a commitment with its metadata and placement form showing. */
  openEdit(commitmentId: string): void;
  /** Opens the same form empty, optionally with goals already selected. */
  openCreate(initialGoalIds?: string[]): void;
  close(): void;
  /** Increments after each applied write so screens reading the same record can refresh. */
  readonly dataVersion: number;
}

const DrawerContext = createContext<CommitmentDrawerApi | undefined>(undefined);

/** The shared drawer entry point. Call outside the provider throws, by design. */
export function useCommitmentDrawer(): CommitmentDrawerApi {
  const drawer = useContext(DrawerContext);
  if (drawer === undefined) throw new Error('The commitment drawer is not mounted.');
  return drawer;
}

export interface CommitmentDrawerHostProps {
  children: ReactNode;
}

/**
 * Mounts the one commitment drawer for the app and tells its screens when a write lands.
 * Later screens such as Roadmap open records with `useCommitmentDrawer().open(id)`.
 */
export function CommitmentDrawerHost({ children }: CommitmentDrawerHostProps) {
  const [dataVersion, setDataVersion] = useState(0);
  const store = useMemo(
    () =>
      createCommitmentDrawerStore(createHttpCommitmentsClient(), () =>
        setDataVersion((n) => n + 1),
      ),
    [],
  );
  const state = useSyncExternalStore(store.subscribe, store.getState);
  const trigger = useRef<HTMLElement | null>(null);
  const wasOpen = useRef(false);
  const openedId = state.status === 'closed' ? undefined : state.id;

  const close = useCallback(() => store.close(), [store]);
  const open = useCallback(
    (id: string) => {
      trigger.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      void store.open(id);
    },
    [store],
  );
  const openEdit = useCallback(
    (id: string) => {
      trigger.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      void store.openEdit(id);
    },
    [store],
  );
  const openCreate = useCallback(
    (initialGoalIds?: string[]) => {
      trigger.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      void store.openCreate(initialGoalIds);
    },
    [store],
  );
  const api = useMemo<CommitmentDrawerApi>(
    () => ({ open, openEdit, openCreate, close, dataVersion }),
    [open, openEdit, openCreate, close, dataVersion],
  );

  // The ready drawer owns Escape so an open form can take it first.
  useEscape(close, state.status === 'loading' || state.status === 'error');

  useEffect(() => {
    if (openedId !== undefined) wasOpen.current = true;
  }, [openedId]);

  useEffect(() => {
    if (openedId !== undefined || !wasOpen.current) return;
    wasOpen.current = false;
    trigger.current?.focus();
    trigger.current = null;
  }, [openedId]);

  return (
    <DrawerContext.Provider value={api}>
      <div inert={state.status !== 'closed' && state.status !== 'loading'}>{children}</div>
      {state.status === 'ready' ? (
        <CommitmentDrawer
          key={`${state.id}:${state.mode}`}
          commitment={state.commitment}
          periods={state.periods}
          goals={state.goals}
          resources={state.resources}
          store={store}
          initialEditing={state.mode === 'edit'}
          onClose={close}
        />
      ) : state.status === 'create' ? (
        <CreateCommitment
          key="new"
          periods={state.periods}
          goals={state.goals}
          resources={state.resources}
          initialGoalIds={state.initialGoalIds}
          store={store}
          onClose={close}
        />
      ) : state.status === 'error' ? (
        <div className="drawer-backdrop">
          <aside
            className="commitment-drawer"
            role="dialog"
            aria-modal="true"
            aria-label="Commitment detail"
          >
            <header className="drawer-head">
              <h2>Commitment</h2>
              <button
                type="button"
                className="drawer-close"
                aria-label="Close commitment"
                onClick={close}
              >
                <X size={18} aria-hidden="true" />
              </button>
            </header>
            <p className="drawer-error" role="alert">
              {state.error}
            </p>
          </aside>
        </div>
      ) : null}
    </DrawerContext.Provider>
  );
}

interface CommitmentDrawerProps {
  commitment: CommitmentItem;
  periods: PeriodSummary[];
  goals: GoalSummary[];
  resources: ResourceSummary[];
  store: {
    setState(state: CommitmentState): Promise<string | undefined>;
    update(values: CommitmentValues): Promise<string | { stale: true } | undefined>;
  };
  initialEditing: boolean;
  onClose: () => void;
}

function CommitmentDrawer({
  commitment,
  periods,
  goals,
  resources,
  store,
  initialEditing,
  onClose,
}: CommitmentDrawerProps) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const pencilRef = useRef<HTMLButtonElement>(null);
  const formRef = useRef<HTMLDivElement>(null);
  const wasEditing = useRef(false);
  const [editing, setEditing] = useState(initialEditing);
  const [epoch, setEpoch] = useState(0);
  const [notice, setNotice] = useState<string>();
  const [writing, setWriting] = useState(false);
  const [error, setError] = useState<string>();

  useEffect(() => {
    closeRef.current?.focus();
  }, []);

  // The form's own Escape listener is the only one while it is open.
  useEscape(onClose, !editing);

  useEffect(() => {
    if (wasEditing.current && !editing) pencilRef.current?.focus();
    wasEditing.current = editing;
  }, [editing]);

  useEffect(() => {
    if (!editing) return;
    formRef.current?.querySelector<HTMLElement>('input, select')?.focus();
  }, [editing, epoch]);

  function beginEdit() {
    setError(undefined);
    setNotice(undefined);
    setEditing(true);
  }

  function cancelEdit() {
    setNotice(undefined);
    setEditing(false);
  }

  async function save(values: CommitmentValues) {
    const message = await store.update(values);
    if (typeof message === 'object') {
      setEpoch((n) => n + 1);
      setNotice('Changed elsewhere. Showing the saved record.');
    }
    return message;
  }

  async function changeState(state: CommitmentState) {
    if (writing) return;
    setWriting(true);
    setError(undefined);
    const message = await store.setState(state);
    setWriting(false);
    if (message !== undefined) setError(message);
  }

  return (
    <div
      className="drawer-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget && !editing && !writing) onClose();
      }}
    >
      <aside
        className="commitment-drawer"
        role="dialog"
        aria-modal="true"
        aria-label={`${commitment.title} detail`}
      >
        <header className="drawer-head">
          <h2>{commitment.title}</h2>
          <div className="drawer-actions">
            {editing ? null : (
              <button
                ref={pencilRef}
                type="button"
                className="drawer-pencil"
                aria-label={`Edit ${commitment.title}`}
                onClick={beginEdit}
              >
                <PencilIcon />
              </button>
            )}
            <button
              ref={closeRef}
              type="button"
              className="drawer-close"
              aria-label={`Close ${commitment.title}`}
              onClick={onClose}
            >
              <X size={18} aria-hidden="true" />
            </button>
          </div>
        </header>

        <p className="drawer-type">{typeMarker(commitment)}</p>

        {editing ? (
          <>
            {notice === undefined ? null : (
              <p className="drawer-note" role="status">
                {notice}
              </p>
            )}
            <div ref={formRef}>
              <CommitmentForm
                key={epoch}
                initial={commitment}
                periods={periods}
                goals={goals}
                resources={resources}
                showClose={false}
                onSave={save}
                onClose={cancelEdit}
              />
            </div>
          </>
        ) : (
          <>
            {commitment.resume_note && (
              <section className="drawer-section">
                <h3>Resume note</h3>
                <p>{commitment.resume_note}</p>
              </section>
            )}
            {commitment.resources.length > 0 && (
              <section className="drawer-section">
                <h3>Resources</h3>
                <CommitmentLinks links={commitment.resources} resources={resources} />
              </section>
            )}
            <dl className="drawer-facts">
              {commitment.scope && (
                <div>
                  <dt>Scope</dt>
                  <dd>{commitment.scope}</dd>
                </div>
              )}
              {commitment.workload === null ? null : (
                <div>
                  <dt>Workload</dt>
                  <dd>{COMMITMENT_WORKLOAD_LABELS[commitment.workload]}</dd>
                </div>
              )}
              {commitment.type === 'university_course' ? (
                <div>
                  <dt>Credits</dt>
                  <dd>
                    {commitment.credits === null ? 'Unknown' : formatCredits(commitment.credits)}
                  </dd>
                </div>
              ) : null}
              <div>
                <dt>Placements</dt>
                <dd>
                  {commitment.periods.length === 0 ? (
                    'No period decided'
                  ) : (
                    <ul>
                      {commitment.periods.map((period) => (
                        <li key={period.id}>
                          <a href={`/roadmap?period=${encodeURIComponent(period.id)}`}>
                            {period.name}
                          </a>
                        </li>
                      ))}
                    </ul>
                  )}
                </dd>
              </div>
              {commitment.goals.length === 0 ? null : (
                <div>
                  <dt>Goals</dt>
                  <dd>
                    <ul>
                      {commitment.goals.map((goal) => (
                        <li key={goal.id}>
                          <a href={`/goals?goal=${encodeURIComponent(goal.id)}`}>{goal.title}</a>
                        </li>
                      ))}
                    </ul>
                  </dd>
                </div>
              )}
              {commitment.topics.length > 0 && (
                <div>
                  <dt>Topics</dt>
                  <dd>
                    <ul>
                      {commitment.topics.map((topic) => (
                        <li key={topic.id}>
                          <a href={`/knowledge?topic=${encodeURIComponent(topic.id)}`}>
                            {topic.name}
                          </a>
                        </li>
                      ))}
                    </ul>
                  </dd>
                </div>
              )}
              {commitment.started_date && (
                <div>
                  <dt>Started</dt>
                  <dd>{formatShortDate(commitment.started_date)}</dd>
                </div>
              )}
              {commitment.finished_date && (
                <div>
                  <dt>Finished</dt>
                  <dd>{formatShortDate(commitment.finished_date)}</dd>
                </div>
              )}
            </dl>
          </>
        )}

        <div className="drawer-states" role="group" aria-label="State">
          {COMMITMENT_STATES.map((state) => (
            <button
              key={state}
              type="button"
              aria-pressed={state === commitment.state}
              className={`drawer-state${state === commitment.state ? ' current' : ''}`}
              disabled={writing}
              onClick={() => void changeState(state)}
            >
              {COMMITMENT_STATE_LABELS[state]}
            </button>
          ))}
        </div>

        {error === undefined ? null : (
          <p className="drawer-error" role="alert">
            {error}
          </p>
        )}
      </aside>
    </div>
  );
}

interface CreateCommitmentProps {
  periods: PeriodSummary[];
  goals: GoalSummary[];
  resources: ResourceSummary[];
  initialGoalIds: string[];
  store: {
    create(values: CommitmentValues): Promise<CommitmentSaveResult>;
  };
  onClose: () => void;
}

function CreateCommitment({
  periods,
  goals,
  resources,
  initialGoalIds,
  store,
  onClose,
}: CreateCommitmentProps) {
  const saved = useRef(false);

  async function save(values: CommitmentValues) {
    const result = await store.create(values);
    if (result === undefined) saved.current = true;
    return result;
  }

  // The form calls onClose after a successful save too; the created record stays open.
  function dismiss() {
    if (!saved.current) onClose();
  }

  return (
    <CommitmentForm
      periods={periods}
      goals={goals}
      resources={resources}
      initialGoalIds={initialGoalIds}
      onSave={save}
      onClose={dismiss}
    />
  );
}

export function typeMarker(commitment: CommitmentItem): string {
  if (commitment.type === 'university_course' && commitment.course_code !== null) {
    return commitment.course_code;
  }
  return COMMITMENT_TYPE_LABELS[commitment.type];
}
