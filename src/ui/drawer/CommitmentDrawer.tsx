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
      {children}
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
        <CreateCommitmentDrawer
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
                ×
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

  const placements =
    commitment.periods.length === 0
      ? 'No period decided'
      : commitment.periods.map((period) => period.name).join(', ');

  return (
    <div className="drawer-backdrop">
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
              ×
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
          <dl className="drawer-facts">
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
              <dd>{placements}</dd>
            </div>
            {commitment.goals.length === 0 ? null : (
              <div>
                <dt>Goals</dt>
                <dd>{commitment.goals.map((goal) => goal.title).join(' · ')}</dd>
              </div>
            )}
          </dl>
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

interface CreateCommitmentDrawerProps {
  periods: PeriodSummary[];
  goals: GoalSummary[];
  resources: ResourceSummary[];
  initialGoalIds: string[];
  store: {
    create(values: CommitmentValues): Promise<CommitmentSaveResult>;
  };
  onClose: () => void;
}

/** The drawer's create mode: the pencil form empty, with no compact detail to return to. */
function CreateCommitmentDrawer({
  periods,
  goals,
  resources,
  initialGoalIds,
  store,
  onClose,
}: CreateCommitmentDrawerProps) {
  const formRef = useRef<HTMLDivElement>(null);
  const saved = useRef(false);

  useEffect(() => {
    formRef.current?.querySelector<HTMLElement>('input, select')?.focus();
  }, []);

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
    <div className="drawer-backdrop">
      <aside
        className="commitment-drawer"
        role="dialog"
        aria-modal="true"
        aria-label="New commitment"
      >
        <div ref={formRef}>
          <CommitmentForm
            periods={periods}
            goals={goals}
            resources={resources}
            initialGoalIds={initialGoalIds}
            onSave={save}
            onClose={dismiss}
          />
        </div>
      </aside>
    </div>
  );
}

export function typeMarker(commitment: CommitmentItem): string {
  if (commitment.type === 'university_course' && commitment.course_code !== null) {
    return commitment.course_code;
  }
  return COMMITMENT_TYPE_LABELS[commitment.type];
}
