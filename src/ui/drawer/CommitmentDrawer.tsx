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
} from '../../operations/types.js';
import {
  COMMITMENT_STATE_LABELS,
  COMMITMENT_TYPE_LABELS,
  COMMITMENT_WORKLOAD_LABELS,
} from '../labels.js';
import { createHttpCommitmentsClient } from '../commitments/client.js';
import { formatCredits } from '../commitments/credits.js';
import { useEscape } from '../useEscape.js';
import { createCommitmentDrawerStore } from './drawer.js';
import './drawer.css';

export interface CommitmentDrawerApi {
  /** Opens any commitment by ID; every screen uses this one entry point. */
  open(commitmentId: string): void;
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
  const api = useMemo<CommitmentDrawerApi>(
    () => ({ open, close, dataVersion }),
    [open, close, dataVersion],
  );

  useEscape(close, openedId !== undefined);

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
          key={state.id}
          commitment={state.commitment}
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
  store: { setState(state: CommitmentState): Promise<string | undefined> };
  onClose: () => void;
}

function CommitmentDrawer({ commitment, store, onClose }: CommitmentDrawerProps) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const [writing, setWriting] = useState(false);
  const [error, setError] = useState<string>();

  useEffect(() => {
    closeRef.current?.focus();
  }, []);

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
          <button
            ref={closeRef}
            type="button"
            className="drawer-close"
            aria-label={`Close ${commitment.title}`}
            onClick={onClose}
          >
            ×
          </button>
        </header>

        <p className="drawer-type">{typeMarker(commitment)}</p>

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
              <dd>{commitment.credits === null ? 'Unknown' : formatCredits(commitment.credits)}</dd>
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

export function typeMarker(commitment: CommitmentItem): string {
  if (commitment.type === 'university_course' && commitment.course_code !== null) {
    return commitment.course_code;
  }
  return COMMITMENT_TYPE_LABELS[commitment.type];
}
