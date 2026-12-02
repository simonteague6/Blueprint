import { useEffect, useMemo, useState } from 'react';
import type {
  CommitmentItem,
  OverviewItem,
  PeriodItem,
  PeriodSummary,
} from '../../operations/types.js';
import { localToday } from '../../shared/today.js';
import { COMMITMENT_WORKLOAD_LABELS } from '../labels.js';
import { messageOf } from '../message.js';
import { typeMarker, useCommitmentDrawer } from '../drawer/CommitmentDrawer.js';
import { formatPeriodDate, formatPeriodRange } from '../periods/dates.js';
import { comparePeriods, PeriodStrip } from '../roadmap/PeriodStrip.js';
import { createHttpHomeClient, type HomeClient } from './client.js';
import './home.css';

const DAY = 86_400_000;

interface HomeCard {
  commitment: CommitmentItem;
  placements: string[];
}

interface HomeHeaderData {
  today: string;
  periods: PeriodSummary[];
  current: PeriodSummary[];
  future: PeriodSummary[];
  shown: PeriodSummary[];
  ended: Set<string>;
  noticeCounts: Map<string, number>;
}

type HomeState =
  | { status: 'loading' }
  | { status: 'error'; error: string }
  | { status: 'ready'; empty: boolean; header: HomeHeaderData; cards: HomeCard[] };

export interface HomeScreenProps {
  client?: HomeClient;
  /** Bumped by the drawer after each write, so the column rereads without a reload. */
  dataVersion?: number;
}

/** Current Focus: the app's daily answer, composed from the overview, periods, and commitment reads. */
export function HomeScreen({ client: supplied, dataVersion = 0 }: HomeScreenProps) {
  const client = useMemo(() => supplied ?? createHttpHomeClient(), [supplied]);
  const drawer = useCommitmentDrawer();
  const [state, setState] = useState<HomeState>({ status: 'loading' });

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const [active, periodReads, overview] = await Promise.all([
          client.listActiveCommitments(),
          readAllPeriods(client),
          client.getOverview(),
        ]);
        if ('error' in active) throw new Error(active.error.message);
        if ('error' in periodReads) throw new Error(periodReads.error.message);
        if ('error' in overview) throw new Error(overview.error.message);

        const today = localToday();
        const periods = [...periodReads.items].sort(comparePeriods);
        const current = periods.filter(
          (period) => period.start_date <= today && period.end_date >= today,
        );
        const future = periods.filter((period) => period.start_date > today).slice(0, 2);
        const endedCandidates = periods.filter((period) => period.end_date < today);

        const [periodItems, commitmentReads] = await Promise.all([
          Promise.all(
            [...current, ...future, ...endedCandidates].map((period) =>
              client.getPeriod(period.id),
            ),
          ),
          Promise.all(active.items.map((summary) => client.getCommitment(summary.id))),
        ]);
        if (cancelled) return;

        const byId = new Map<string, PeriodItem>();
        for (const read of periodItems) {
          if ('error' in read) throw new Error(read.error.message);
          byId.set(read.item.id, read.item);
        }
        const ended = new Set(
          endedCandidates
            .filter((period) =>
              byId
                .get(period.id)
                ?.commitments.some((reference) => reference.notice === 'ended_leftover'),
            )
            .map((period) => period.id),
        );
        const shown = [...periods.filter((period) => ended.has(period.id)), ...current, ...future]
          .filter((period, index, all) => all.findIndex((item) => item.id === period.id) === index)
          .sort(comparePeriods);

        const noticeCounts = new Map<string, number>();
        for (const period of shown) {
          const count =
            byId.get(period.id)?.commitments.filter((reference) => reference.notice !== null)
              .length ?? 0;
          noticeCounts.set(period.id, count);
        }

        const periodNames = new Map(periods.map((period) => [period.id, period.name]));
        const cards: HomeCard[] = [];
        for (const read of commitmentReads) {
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
          header: { today, periods, current, future, shown, ended, noticeCounts },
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
        <>
          <PeriodHeader ready={state.header} />
          <section className="focus" aria-label="Active commitments">
            <div className="focus-heading">
              <h2>Active commitments</h2>
              <span className="num">{state.cards.length}</span>
            </div>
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
        </>
      )}
    </section>
  );
}

function PeriodHeader({ ready }: { ready: HomeHeaderData }) {
  const { today, periods, current, future, shown, ended, noticeCounts } = ready;

  return (
    <section className="period" aria-label="Period">
      <div className="period-heads">
        {current.length === 0 ? (
          <div className="period-title">
            <div className="period-main">
              <h1>{periods.length === 0 ? 'No periods' : 'No current period'}</h1>
              <span className="dates">{formatPeriodDate(today)}</span>
            </div>
          </div>
        ) : (
          current.map((period, index) => {
            const count = noticeCounts.get(period.id) ?? 0;
            const daysLeft = daysBetween(today, period.end_date);
            return (
              <div className={`period-title${index === 0 ? '' : ' sub'}`} key={period.id}>
                {index === 0 ? null : <span className="also-current">also current</span>}
                <div className="period-main">
                  {index === 0 ? <h1>{period.name}</h1> : <h2>{period.name}</h2>}
                  <span className="dates">
                    {formatPeriodRange(period.start_date, period.end_date)}
                  </span>
                </div>
                <div className="period-stats">
                  <span className="left">
                    <span className="num">{daysLeft}</span> {daysLeft === 1 ? 'day' : 'days'} left
                  </span>
                  {count === 0 ? null : <NoticeCount period={period} count={count} />}
                </div>
              </div>
            );
          })
        )}
      </div>
      {current.length === 0 ? (
        <p className="period-empty">Active commitments still show below.</p>
      ) : null}

      <PeriodStrip
        periods={shown}
        today={today}
        notes={(period) => {
          if (!ended.has(period.id)) return null;
          const count = noticeCounts.get(period.id) ?? 0;
          return count === 0 ? null : <NoticeCount period={period} count={count} />;
        }}
      />

      {future.length === 0 ? null : (
        <div className="next-row">
          <span className="next-label">Next</span>
          <ul className="next-periods" aria-label="Next periods">
            {future.map((period) => (
              <li key={period.id}>
                {period.name} <span className="num">{untilLabel(period.start_date, today)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function NoticeCount({ period, count }: { period: PeriodSummary; count: number }) {
  return (
    <a
      className="notice-count"
      href={`/roadmap?period=${encodeURIComponent(period.id)}`}
      aria-label={`${count} ${count === 1 ? 'notice' : 'notices'} in ${period.name}`}
    >
      {count} {count === 1 ? 'notice' : 'notices'}
    </a>
  );
}

function toMs(iso: string): number {
  return Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));
}

function daysBetween(from: string, to: string): number {
  return Math.round((toMs(to) - toMs(from)) / DAY);
}

function untilLabel(iso: string, today: string): string {
  const days = daysBetween(today, iso);
  if (days <= 0) return 'now';
  if (days < 14) return `in ${days} ${days === 1 ? 'day' : 'days'}`;
  if (days < 92) return `in ${Math.round(days / 7)} wk`;
  return `in ${Math.round(days / 30.4)} mo`;
}

async function readAllPeriods(client: HomeClient) {
  const items: PeriodSummary[] = [];
  let cursor: string | undefined;
  for (;;) {
    const result = await client.listPeriods(cursor);
    if ('error' in result) return result;
    items.push(...result.items);
    if (result.next_cursor === null) return { items };
    cursor = result.next_cursor;
  }
}

function isEmptyDataset(overview: OverviewItem): boolean {
  const counts = overview.commitment_counts;
  const commitments =
    counts.planned + counts.active + counts.paused + counts.completed + counts.dropped;
  return overview.career_direction === null && overview.goals.total === 0 && commitments === 0;
}
