import { useEffect, useMemo, useState } from 'react';
import type { CommitmentItem, OverviewItem } from '../../operations/types.js';
import { COMMITMENT_WORKLOAD_LABELS } from '../labels.js';
import { messageOf } from '../message.js';
import { typeMarker, useCommitmentDrawer } from '../drawer/CommitmentDrawer.js';
import { createHttpHomeClient, type HomeClient } from './client.js';
import './home.css';

interface HomeCard {
  commitment: CommitmentItem;
  placements: string[];
}

type HomeState =
  | { status: 'loading' }
  | { status: 'error'; error: string }
  | { status: 'ready'; empty: boolean; cards: HomeCard[] };

export interface HomeScreenProps {
  client?: HomeClient;
  /** Bumped by the drawer after each write, so the column rereads without a reload. */
  dataVersion?: number;
}

/** Current Focus: the app's daily answer, composed from the overview and commitment reads. */
export function HomeScreen({ client: supplied, dataVersion = 0 }: HomeScreenProps) {
  const client = useMemo(() => supplied ?? createHttpHomeClient(), [supplied]);
  const drawer = useCommitmentDrawer();
  const [state, setState] = useState<HomeState>({ status: 'loading' });

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const [active, periods, overview] = await Promise.all([
          client.listActiveCommitments(),
          client.listPeriods(),
          client.getOverview(),
        ]);
        if ('error' in active) throw new Error(active.error.message);
        if ('error' in periods) throw new Error(periods.error.message);
        if ('error' in overview) throw new Error(overview.error.message);

        const reads = await Promise.all(
          active.items.map((summary) => client.getCommitment(summary.id)),
        );
        if (cancelled) return;

        const periodNames = new Map(periods.items.map((period) => [period.id, period.name]));
        const cards: HomeCard[] = [];
        for (const read of reads) {
          if ('error' in read) throw new Error(read.error.message);
          cards.push({
            commitment: read.item,
            placements: read.item.periods.map(
              (period) => periodNames.get(period.id) ?? period.name,
            ),
          });
        }

        setState({
          status: 'ready',
          empty: isEmptyDataset(overview.item),
          cards,
        });
      } catch (cause) {
        if (!cancelled) setState({ status: 'error', error: messageOf(cause) });
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [client, dataVersion]);

  return (
    <section className="home" aria-label="Home">
      {state.status === 'loading' ? null : state.status === 'error' ? (
        <p className="home-empty" role="alert">
          Could not load Home: {state.error}
        </p>
      ) : state.empty ? (
        <p className="home-empty">New here? Ask your agent to help set this up.</p>
      ) : (
        <section className="focus" aria-label="Active commitments">
          <ol className="focus-list">
            {state.cards.map(({ commitment, placements }) => (
              <li key={commitment.id}>
                <button
                  type="button"
                  className="focus-card"
                  onClick={() => drawer.open(commitment.id)}
                >
                  <span className="focus-head">
                    <span className="focus-title">{commitment.title}</span>
                    <span className="focus-type">{typeMarker(commitment)}</span>
                  </span>
                  {commitment.resume_note === null ? null : (
                    <span className="focus-resume">{commitment.resume_note}</span>
                  )}
                  <span className="focus-badges">
                    <span
                      className={`focus-placement${placements.length === 0 ? ' undecided' : ''}`}
                    >
                      {placements.length === 0 ? 'No period decided' : placements.join(', ')}
                    </span>
                    <span className="focus-workload">
                      {commitment.workload === null
                        ? ''
                        : COMMITMENT_WORKLOAD_LABELS[commitment.workload]}
                    </span>
                    <span className="focus-goals">
                      {commitment.goals.map((goal) => goal.title).join(' · ')}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ol>
        </section>
      )}
    </section>
  );
}

function isEmptyDataset(overview: OverviewItem): boolean {
  const counts = overview.commitment_counts;
  const commitments =
    counts.planned + counts.active + counts.paused + counts.completed + counts.dropped;
  return overview.career_direction === null && overview.goals.total === 0 && commitments === 0;
}
