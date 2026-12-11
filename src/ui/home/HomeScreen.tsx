import { useEffect, useMemo, useState } from 'react';
import {
  AlarmClock,
  Award,
  BookOpen,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  CodeXml,
  FolderKanban,
  GraduationCap,
  Laptop,
  PlayCircle,
  Plus,
  Target,
} from 'lucide-react';
import type {
  CommitmentItem,
  OverviewItem,
  PeriodItem,
  PeriodSummary,
  ResourceSummary,
} from '../../operations/types.js';
import { localToday } from '../../shared/today.js';
import { COMMITMENT_WORKLOAD_LABELS } from '../labels.js';
import { CommitmentLinks } from '../CommitmentLinks.js';
import { readAll } from '../http.js';
import { messageOf } from '../message.js';
import { typeMarker, useCommitmentDrawer } from '../drawer/CommitmentDrawer.js';
import { formatShortDate } from '../periods/dates.js';
import { comparePeriods, PeriodStrip } from '../roadmap/PeriodStrip.js';
import { createHttpHomeClient, type HomeClient } from './client.js';
import './home.css';

const DAY = 86_400_000;

const shortDate = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
});

function compactDate(iso: string): string {
  return shortDate.format(new Date(`${iso}T00:00:00Z`));
}

/** The header's one-line date range, with repeated parts stated only once. */
function compactRange(start: string, end: string): string {
  const startYear = start.slice(0, 4);
  const endYear = end.slice(0, 4);
  if (start === end) return `${compactDate(start)}, ${startYear}`;
  if (startYear !== endYear) {
    return `${compactDate(start)}, ${startYear} – ${compactDate(end)}, ${endYear}`;
  }
  if (start.slice(5, 7) === end.slice(5, 7)) {
    return `${compactDate(start)}–${Number(end.slice(8, 10))}, ${endYear}`;
  }
  return `${compactDate(start)} – ${compactDate(end)}, ${endYear}`;
}

const typeIcons = {
  university_course: GraduationCap,
  course: Laptop,
  certification: Award,
  reading: BookOpen,
  project: FolderKanban,
  practice: CodeXml,
  video: PlayCircle,
};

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
  | {
      status: 'ready';
      empty: boolean;
      header: HomeHeaderData;
      cards: HomeCard[];
      resources: ResourceSummary[];
    };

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
          readAll((cursor) => client.listActiveCommitments(cursor)),
          readAll((cursor) => client.listPeriods(cursor)),
          client.getOverview(),
        ]);
        if (cancelled) return;
        if ('error' in overview) throw new Error(overview.error.message);

        const today = localToday();
        const periods = periodReads.sort(comparePeriods);
        const current = periods.filter(
          (period) => period.start_date <= today && period.end_date >= today,
        );
        const future = periods.filter((period) => period.start_date > today).slice(0, 2);
        const endedCandidates = periods.filter((period) => period.end_date < today);

        const [periodItems, commitmentReads, resources] = await Promise.all([
          Promise.all(
            [...current, ...future, ...endedCandidates].map((period) =>
              client.getPeriod(period.id),
            ),
          ),
          Promise.all(active.map((summary) => client.getCommitment(summary.id))),
          // Without URLs, the shortcuts still open their saved records in Resources.
          active.length && overview.item.resources.total
            ? readAll((cursor) => client.listResources({ cursor })).catch(() => [])
            : [],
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
          resources,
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
      {state.status === 'loading' ? (
        <p role="status" className="home-empty">
          Loading Home…
        </p>
      ) : state.status === 'error' ? (
        <p className="home-empty" role="alert">
          Could not load Home: {state.error}
        </p>
      ) : state.empty ? (
        <div className="home-start">
          <h1>Active commitments</h1>
          <p className="home-empty">New here? Ask your agent to help set this up.</p>
          <button type="button" className="primary-action" onClick={() => drawer.openCreate()}>
            <Plus size={16} aria-hidden="true" />
            New commitment
          </button>
        </div>
      ) : (
        <>
          <PeriodHeader ready={state.header} />
          <section className="focus" aria-label="Active commitments">
            <div className="focus-heading">
              <h2>Active commitments</h2>
              <span className="num">{state.cards.length}</span>
              <button
                type="button"
                className="primary-action"
                title="New commitment"
                onClick={() => drawer.openCreate()}
              >
                <Plus size={16} aria-hidden="true" />
                New commitment
              </button>
            </div>
            {state.cards.length === 0 && (
              <p className="home-empty">
                No active commitments. <a href="/roadmap">Open your roadmap</a>
              </p>
            )}
            <ol className="focus-list">
              {state.cards.map(({ commitment, placements }) => {
                const Icon = typeIcons[commitment.type];
                const goals = commitment.goals.map((goal) => goal.title).join(' · ');
                return (
                  <li key={commitment.id}>
                    <button
                      type="button"
                      className="focus-card"
                      onClick={() => drawer.open(commitment.id)}
                    >
                      <Icon className="focus-icon" size={23} aria-hidden="true" />
                      <span className="focus-head">
                        <span className="focus-title">{commitment.title}</span>
                        <span className="focus-type">{typeMarker(commitment)}</span>
                      </span>
                      {commitment.resume_note === null ? null : (
                        <span className="focus-resume">{commitment.resume_note}</span>
                      )}
                      <span className="focus-badges">
                        <span className="focus-placement" title={placements.join(', ')}>
                          <CalendarDays size={14} aria-hidden="true" />
                          <span>
                            {placements.length === 0 ? 'No period decided' : placements.join(', ')}
                          </span>
                        </span>
                        <span className="focus-workload" title="Workload">
                          {commitment.workload && (
                            <span
                              aria-hidden="true"
                              className={`workload-meter ${commitment.workload}`}
                            >
                              <i />
                              <i />
                              <i />
                            </span>
                          )}
                          {commitment.workload === null
                            ? ''
                            : COMMITMENT_WORKLOAD_LABELS[commitment.workload]}
                        </span>
                        <span className="focus-goals" title={goals}>
                          {goals && (
                            <>
                              <Target size={14} aria-hidden="true" />
                              <span className="sr-only">{goals}</span>
                              <span
                                aria-hidden="true"
                                data-count={`${commitment.goals.length} ${commitment.goals.length === 1 ? 'goal' : 'goals'}`}
                              />
                            </>
                          )}
                        </span>
                      </span>
                      <ChevronRight size={18} className="focus-arrow" aria-hidden="true" />
                    </button>
                    <CommitmentLinks
                      compact
                      links={commitment.resources}
                      resources={state.resources}
                    />
                  </li>
                );
              })}
            </ol>
          </section>
        </>
      )}
    </section>
  );
}

function PeriodHeader({ ready }: { ready: HomeHeaderData }) {
  const { today, periods, current, future, shown, ended, noticeCounts } = ready;
  const [showDetails, setShowDetails] = useState(false);
  const hasDetails = shown.length > 0;
  const toggle = hasDetails && (
    <button
      type="button"
      className="timeline-toggle"
      aria-expanded={showDetails}
      onClick={() => setShowDetails(!showDetails)}
    >
      Timeline <ChevronDown size={15} aria-hidden="true" />
    </button>
  );

  return (
    <section className="period" aria-label="Period">
      <div className="period-heads">
        {current.length === 0 ? (
          <div className="period-title">
            <div className="period-main">
              <h1>{periods.length === 0 ? 'No periods' : 'No current period'}</h1>
              <span className="dates">{formatShortDate(today)}</span>
            </div>
            {toggle}
          </div>
        ) : (
          current.map((period, index) => {
            const count = noticeCounts.get(period.id) ?? 0;
            const left = remainingLabel(today, period.end_date);
            const endsToday = left === 'Ends today';
            return (
              <div className={`period-title${index === 0 ? '' : ' sub'}`} key={period.id}>
                {index === 0 ? null : <span className="also-current">also current</span>}
                <div className="period-main">
                  {index === 0 ? <h1>{period.name}</h1> : <h2>{period.name}</h2>}
                  <span className="dates">{compactRange(period.start_date, period.end_date)}</span>
                </div>
                <div className="period-stats">
                  <span className={`left${endsToday ? ' today' : ''}`}>
                    {endsToday ? null : <AlarmClock size={16} aria-hidden="true" />}
                    {left}
                  </span>
                  {count === 0 ? null : <NoticeCount period={period} count={count} />}
                  {index === 0 && toggle}
                </div>
              </div>
            );
          })
        )}
      </div>
      {current.length === 0 ? (
        <p className="period-empty">Active commitments still show below.</p>
      ) : null}

      {ended.size === 0 ? null : (
        <div className="notes">
          {shown
            .filter((period) => ended.has(period.id))
            .map((period) => (
              <span className="note-at" key={period.id}>
                {period.name}{' '}
                <NoticeCount period={period} count={noticeCounts.get(period.id) ?? 0} />
              </span>
            ))}
        </div>
      )}

      {showDetails && hasDetails ? (
        <div className="period-details">
          <PeriodStrip periods={shown} today={today} />
          {future.length === 0 ? null : (
            <div className="next-row">
              <span className="next-label">Coming up</span>
              <ul className="next-periods" aria-label="Upcoming periods">
                {future.map((period) => (
                  <li key={period.id}>
                    <a href={`/roadmap?period=${encodeURIComponent(period.id)}`}>{period.name}</a>{' '}
                    <span className="num">{untilLabel(period.start_date, today)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      ) : null}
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
      <CircleAlert size={14} aria-hidden="true" />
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

function remainingLabel(today: string, end: string): string {
  const days = daysBetween(today, end);
  if (days <= 0) return 'Ends today';
  if (days === 1) return '1 day left';
  return `${days} days left`;
}

function untilLabel(iso: string, today: string): string {
  const days = daysBetween(today, iso);
  if (days <= 0) return 'now';
  if (days < 14) return `in ${days} ${days === 1 ? 'day' : 'days'}`;
  if (days < 92) return `in ${Math.round(days / 7)} wk`;
  return `in ${Math.round(days / 30.4)} mo`;
}

function isEmptyDataset(overview: OverviewItem): boolean {
  const counts = overview.commitment_counts;
  const commitments =
    counts.planned + counts.active + counts.paused + counts.completed + counts.dropped;
  return (
    overview.career_direction === null &&
    overview.goals.total === 0 &&
    commitments === 0 &&
    overview.periods.total === 0 &&
    overview.resources.total === 0 &&
    overview.knowledge.total_topics === 0
  );
}
