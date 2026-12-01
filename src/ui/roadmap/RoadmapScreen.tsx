import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type {
  CommitmentItem,
  CommitmentState,
  CommitmentSummary,
  NoticeType,
  PeriodFields,
  PeriodItem,
  PeriodSummary,
  UniversityTotals,
} from '../../operations/types.js';
import { localToday } from '../../shared/today.js';
import { COMMITMENT_STATE_LABELS, COMMITMENT_WORKLOAD_LABELS } from '../labels.js';
import { messageOf } from '../message.js';
import { typeMarker, useCommitmentDrawer } from '../drawer/CommitmentDrawer.js';
import { formatCredits } from '../commitments/credits.js';
import { formatPeriodRange } from '../periods/dates.js';
import { PeriodEditor } from '../periods/PeriodEditor.js';
import { refusalOf, type PeriodRefusal } from '../periods/periods.js';
import { createHttpRoadmapClient, type RoadmapClient } from './client.js';
import { comparePeriods, PeriodStrip } from './PeriodStrip.js';
import '../periods/periods.css';
import './roadmap.css';

type Page<T> = { items: T[]; next_cursor: string | null } | { error: { message: string } };

interface ProjectionPeriod {
  period: PeriodItem;
  courses: CommitmentItem[];
  totals: UniversityTotals;
}

interface RoadmapData {
  today: string;
  window: PeriodItem[];
  ended: PeriodItem[];
  commitments: Map<string, CommitmentItem>;
  projection: ProjectionPeriod[];
  grandTotal: UniversityTotals | undefined;
}

type RoadmapView = 'periods' | 'projection';

type RoadmapState =
  | { status: 'loading' }
  | { status: 'error'; error: string }
  | { status: 'ready'; data: RoadmapData };

type PeriodForm = { kind: 'create' } | { kind: 'edit'; period: PeriodItem };

interface CardNotice {
  kind: NoticeType;
  periodName: string;
}

interface RoadmapCardData {
  commitment: CommitmentItem;
  notice: CardNotice | null;
}

export interface RoadmapScreenProps {
  client?: RoadmapClient;
  /** Bumped by the drawer after each write, so the board rereads without a reload. */
  dataVersion?: number;
}

/** The Periods view: the reviewed window, ended stubs, overlap strip, and the undecided row. */
export function RoadmapScreen({ client: supplied, dataVersion = 0 }: RoadmapScreenProps) {
  const client = useMemo(() => supplied ?? createHttpRoadmapClient(), [supplied]);
  const drawer = useCommitmentDrawer();
  const [state, setState] = useState<RoadmapState>({ status: 'loading' });
  const [view, setView] = useState<RoadmapView>('periods');
  const [hideUniversity, setHideUniversity] = useState(false);
  const [selectedId, setSelectedId] = useState<string>();
  const [expandedEnded, setExpandedEnded] = useState<ReadonlySet<string>>(() => new Set());
  const [version, setVersion] = useState(0);
  const [periodForm, setPeriodForm] = useState<PeriodForm>();
  const [actionError, setActionError] = useState<string>();
  const [focusPeriodId] = useState(
    () => new URLSearchParams(location.search).get('period') ?? undefined,
  );
  const focusApplied = useRef(false);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setState({ status: 'loading' });
      try {
        const [periods, summaries, universityPeriods] = await Promise.all([
          readAll((cursor) => client.listPeriods({ cursor })),
          readAll((cursor) => client.listCommitments(cursor)),
          client.listPeriods({ university: true }),
        ]);
        if ('error' in universityPeriods) throw new Error(universityPeriods.error.message);
        const today = localToday();
        const sorted = [...periods].sort(comparePeriods);
        const current = sorted.filter(
          (period) => period.start_date <= today && period.end_date >= today,
        );
        const future = sorted.filter((period) => period.start_date > today).slice(0, 2);
        const window = [...current, ...future].sort(comparePeriods);
        const endedCandidates = sorted.filter((period) => period.end_date < today);
        const projectionCandidates = sorted.filter(
          (period) => period.university && period.end_date >= today,
        );
        const relevantPeriods = new Map<string, PeriodSummary>();
        for (const period of [...window, ...endedCandidates, ...projectionCandidates]) {
          relevantPeriods.set(period.id, period);
        }

        const [periodReads, commitmentReads] = await Promise.all([
          Promise.all([...relevantPeriods.values()].map((period) => client.getPeriod(period.id))),
          Promise.all(summaries.map((summary) => client.getCommitment(summary.id))),
        ]);
        if (cancelled) return;

        const periodItems = new Map<string, PeriodItem>();
        for (const read of periodReads) {
          if ('error' in read) throw new Error(read.error.message);
          periodItems.set(read.item.id, read.item);
        }
        const commitments = new Map<string, CommitmentItem>();
        for (const read of commitmentReads) {
          if ('error' in read) throw new Error(read.error.message);
          commitments.set(read.item.id, read.item);
        }

        const windowItems = window.flatMap((period) => {
          const item = periodItems.get(period.id);
          return item === undefined ? [] : [item];
        });
        const ended = endedCandidates.flatMap((period) => {
          const item = periodItems.get(period.id);
          return item === undefined || !hasEndedLeftover(item) ? [] : [item];
        });
        const projection = projectionCandidates.flatMap((summary) => {
          const period = periodItems.get(summary.id);
          const totals = period?.university_totals;
          if (period === undefined || totals === undefined) return [];
          const courses = period.commitments.flatMap((reference) => {
            if (reference.type !== 'university_course') return [];
            const commitment = commitments.get(reference.id);
            return commitment === undefined || commitment.state === 'dropped' ? [] : [commitment];
          });
          return courses.length === 0 ? [] : [{ period, courses, totals }];
        });

        setState({
          status: 'ready',
          data: {
            today,
            window: windowItems,
            ended,
            commitments,
            projection,
            grandTotal: universityPeriods.university_grand_total,
          },
        });
      } catch (cause) {
        if (!cancelled) setState({ status: 'error', error: messageOf(cause) });
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [client, dataVersion, version]);

  useEffect(() => {
    if (state.status !== 'ready' || focusPeriodId === undefined) return;
    if (!state.data.ended.some((period) => period.id === focusPeriodId)) return;
    setExpandedEnded((previous) => {
      if (previous.has(focusPeriodId)) return previous;
      const next = new Set(previous);
      next.add(focusPeriodId);
      return next;
    });
  }, [state, focusPeriodId]);

  useEffect(() => {
    if (state.status !== 'ready' || focusPeriodId === undefined || focusApplied.current) return;
    const target = [...document.querySelectorAll<HTMLElement>('[data-period-id]')].find(
      (element) => element.dataset.periodId === focusPeriodId,
    );
    if (target === undefined) return;
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: 'nearest' });
    focusApplied.current = true;
  }, [state, expandedEnded, focusPeriodId]);

  function toggleEnded(id: string) {
    setExpandedEnded((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function select(id: string) {
    setSelectedId(id);
    drawer.open(id);
  }

  /** Start and Drop are ordinary state writes; the fresh read supplies the token. */
  async function changeState(id: string, next: CommitmentState) {
    setActionError(undefined);
    try {
      const read = await client.getCommitment(id);
      if ('error' in read) {
        setActionError(read.error.message);
        return;
      }
      const result = await client.applyChanges({
        read_tokens: [read.read_token],
        changes: [{ op: 'update_commitment', id, data: { state: next } }],
      });
      if (!result.applied) {
        setActionError(result.errors[0]?.message ?? 'Could not change the state.');
        return;
      }
      setVersion((n) => n + 1);
    } catch (cause) {
      setActionError(messageOf(cause));
    }
  }

  async function savePeriod(values: PeriodFields): Promise<PeriodRefusal | undefined> {
    if (periodForm === undefined) return undefined;
    try {
      if (periodForm.kind === 'create') {
        const result = await client.applyChanges({
          read_tokens: [],
          changes: [{ op: 'create_period', data: values }],
        });
        if (!result.applied) {
          return refusalOf(result.errors[0]?.message ?? 'Could not save the period.');
        }
      } else {
        const read = await client.getPeriod(periodForm.period.id);
        if ('error' in read) return refusalOf(read.error.message);
        const result = await client.applyChanges({
          read_tokens: [read.read_token],
          changes: [{ op: 'update_period', id: periodForm.period.id, data: values }],
        });
        if (!result.applied) {
          return refusalOf(result.errors[0]?.message ?? 'Could not save the period.');
        }
      }
      setPeriodForm(undefined);
      setVersion((n) => n + 1);
      return undefined;
    } catch (cause) {
      return refusalOf(messageOf(cause));
    }
  }

  return (
    <section className="roadmap" aria-label="Roadmap">
      <h1 className="sr-only">Roadmap</h1>
      {periodForm === undefined ? null : (
        <div className="roadmap-period-editor">
          <PeriodEditor
            key={periodForm.kind === 'edit' ? periodForm.period.id : 'new'}
            initial={periodForm.kind === 'edit' ? periodForm.period : undefined}
            onSave={savePeriod}
            onClose={() => setPeriodForm(undefined)}
          />
        </div>
      )}
      {actionError === undefined ? null : (
        <p className="roadmap-error" role="alert">
          {actionError}
        </p>
      )}
      {state.status === 'loading' ? null : state.status === 'error' ? (
        <p className="roadmap-error" role="alert">
          Could not load the roadmap: {state.error}
        </p>
      ) : (
        <Roadmap
          ready={state.data}
          view={view}
          hideUniversity={hideUniversity}
          selectedId={selectedId}
          expandedEnded={expandedEnded}
          focusPeriodId={focusPeriodId}
          onView={setView}
          onToggleUniversity={setHideUniversity}
          onSelect={select}
          onToggleEnded={toggleEnded}
          onEditPlacement={(id) => drawer.openEdit(id)}
          onChangeState={changeState}
          onEditPeriod={(period) => setPeriodForm({ kind: 'edit', period })}
          onCreatePeriod={() => setPeriodForm({ kind: 'create' })}
          onCreateCommitment={drawer.openCreate}
        />
      )}
    </section>
  );
}

interface RoadmapReadyProps {
  ready: RoadmapData;
  view: RoadmapView;
  hideUniversity: boolean;
  selectedId: string | undefined;
  expandedEnded: ReadonlySet<string>;
  focusPeriodId: string | undefined;
  onView(view: RoadmapView): void;
  onToggleUniversity(value: boolean): void;
  onSelect(id: string): void;
  onToggleEnded(id: string): void;
  onEditPlacement(id: string): void;
  onChangeState(id: string, state: CommitmentState): void;
  onEditPeriod(period: PeriodItem): void;
  onCreatePeriod(): void;
  onCreateCommitment(): void;
}

function Roadmap({
  ready,
  view,
  hideUniversity,
  selectedId,
  expandedEnded,
  focusPeriodId,
  onView,
  onToggleUniversity,
  onSelect,
  onToggleEnded,
  onEditPlacement,
  onChangeState,
  onEditPeriod,
  onCreatePeriod,
  onCreateCommitment,
}: RoadmapReadyProps) {
  const endedIds = new Set(ready.ended.map((period) => period.id));
  const boardPeriods = [...ready.ended, ...ready.window].sort(comparePeriods);
  const stripPeriods = boardPeriods;
  const undecided = [...ready.commitments.values()].filter(
    (commitment) =>
      isVisible(commitment) &&
      !(hideUniversity && commitment.type === 'university_course') &&
      commitment.periods.length === 0,
  );
  const template = boardPeriods
    .map((period) =>
      endedIds.has(period.id) && !expandedEnded.has(period.id) ? '96px' : 'minmax(0, 1fr)',
    )
    .join(' ');

  function cardsFor(period: PeriodItem): RoadmapCardData[] {
    const cards: RoadmapCardData[] = [];
    const seen = new Set<string>();
    for (const reference of period.commitments) {
      if (seen.has(reference.id)) continue;
      seen.add(reference.id);
      const commitment = ready.commitments.get(reference.id);
      if (
        commitment === undefined ||
        !isVisible(commitment) ||
        (hideUniversity && commitment.type === 'university_course')
      ) {
        continue;
      }
      cards.push({
        commitment,
        notice:
          reference.notice === null ? null : { kind: reference.notice, periodName: period.name },
      });
    }
    return cards;
  }

  return (
    <>
      <div className="roadmap-toolbar">
        <div className="segmented" role="tablist" aria-label="Roadmap view">
          <button
            type="button"
            role="tab"
            aria-selected={view === 'periods'}
            onClick={() => onView('periods')}
          >
            Periods
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={view === 'projection'}
            onClick={() => onView('projection')}
          >
            University projection
          </button>
        </div>
        <button type="button" className="toolbar-action" onClick={onCreatePeriod}>
          + New period
        </button>
        <button type="button" className="toolbar-action" onClick={onCreateCommitment}>
          + New commitment
        </button>
        {view === 'periods' ? (
          <label className="toggle">
            <input
              type="checkbox"
              checked={hideUniversity}
              onChange={(event) => onToggleUniversity(event.currentTarget.checked)}
            />
            <span className="switch" aria-hidden="true" />
            <span>Hide university courses</span>
          </label>
        ) : null}
      </div>

      {view === 'projection' ? (
        <Projection
          periods={ready.projection}
          grandTotal={ready.grandTotal}
          today={ready.today}
          selectedId={selectedId}
          onSelect={onSelect}
        />
      ) : (
        <>
          <PeriodStrip periods={stripPeriods} today={ready.today} />

          {boardPeriods.length === 0 ? (
            <p className="empty-window">No periods in this window</p>
          ) : (
            <div
              className="board"
              style={{ '--board-template': template } as CSSProperties}
              aria-label="Periods"
            >
              {boardPeriods.map((period) =>
                endedIds.has(period.id) ? (
                  expandedEnded.has(period.id) ? (
                    <PeriodColumn
                      key={period.id}
                      period={period}
                      cards={cardsFor(period)}
                      today={ready.today}
                      selectedId={selectedId}
                      focused={period.id === focusPeriodId}
                      onSelect={onSelect}
                      onEditPlacement={onEditPlacement}
                      onChangeState={onChangeState}
                      onEditPeriod={onEditPeriod}
                      onCollapse={() => onToggleEnded(period.id)}
                    />
                  ) : (
                    <EndedStub
                      key={period.id}
                      period={period}
                      count={
                        period.commitments.filter(
                          (reference) => reference.notice === 'ended_leftover',
                        ).length
                      }
                      onExpand={() => onToggleEnded(period.id)}
                    />
                  )
                ) : (
                  <PeriodColumn
                    key={period.id}
                    period={period}
                    cards={cardsFor(period)}
                    today={ready.today}
                    selectedId={selectedId}
                    focused={period.id === focusPeriodId}
                    onSelect={onSelect}
                    onEditPlacement={onEditPlacement}
                    onChangeState={onChangeState}
                    onEditPeriod={onEditPeriod}
                  />
                ),
              )}
            </div>
          )}

          <section className="undecided-row" aria-label="No period decided">
            <h2 className="undecided-head">
              No period decided <span className="num">{undecided.length}</span>
            </h2>
            <div className="undecided-grid">
              {undecided.map((commitment) => (
                <RoadmapCard
                  key={commitment.id}
                  commitment={commitment}
                  notice={null}
                  periodId={null}
                  selected={commitment.id === selectedId}
                  onSelect={onSelect}
                  onEditPlacement={onEditPlacement}
                  onChangeState={onChangeState}
                />
              ))}
            </div>
          </section>
        </>
      )}
    </>
  );
}

interface ProjectionProps {
  periods: ProjectionPeriod[];
  grandTotal: UniversityTotals | undefined;
  today: string;
  selectedId: string | undefined;
  onSelect(id: string): void;
}

/** The University projection view: marked, not-ended periods and their credit reads. */
function Projection({ periods, grandTotal, today, selectedId, onSelect }: ProjectionProps) {
  if (periods.length === 0) {
    return <p className="empty-window">No university courses in marked periods</p>;
  }

  return (
    <div className="projection">
      {grandTotal === undefined ? null : (
        <div className="proj-summary">
          {grandTotal.missing === 0 ? null : (
            <p className="proj-unknown">{unknownCredits(grandTotal.missing)}</p>
          )}
          <p className="proj-total">
            <span className="num">{formatCredits(grandTotal.credits)}</span>{' '}
            {grandTotal.credits === 100 ? 'credit' : 'credits'} across{' '}
            {periods.length === 1 ? '1 period' : `${periods.length} periods`}
          </p>
        </div>
      )}
      <div className="proj-grid" style={{ '--proj-cols': periods.length } as CSSProperties}>
        {periods.map(({ period, courses, totals }) => (
          <section
            key={period.id}
            className={`proj-col${isCurrent(period, today) ? ' current' : ''}`}
            aria-label={period.name}
            data-period-id={period.id}
          >
            <header className="col-head">
              <h2>{period.name}</h2>
              <span className="dates">{creditsText(totals.credits)}</span>
              {totals.missing === 0 ? null : (
                <span className="proj-unknown">{unknownCredits(totals.missing)}</span>
              )}
              {isCurrent(period, today) ? (
                <span className="current-mark">
                  <i aria-hidden="true" />
                  Current
                </span>
              ) : null}
            </header>
            <ul>
              {courses.map((course) => (
                <li key={course.id}>
                  <button
                    type="button"
                    className={`proj-row${course.id === selectedId ? ' selected' : ''}`}
                    aria-pressed={course.id === selectedId}
                    onClick={() => onSelect(course.id)}
                  >
                    <span className="code">{course.course_code ?? 'No code'}</span>
                    <span className="ptitle">{course.title}</span>
                    <span className={`num cr${course.credits === null ? ' unknown' : ''}`}>
                      {course.credits === null ? 'Unknown' : creditsText(course.credits)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}

function creditsText(hundredths: number): string {
  const credits = formatCredits(hundredths);
  return `${credits} ${credits === '1' ? 'credit' : 'credits'}`;
}

function unknownCredits(missing: number): string {
  return `${missing} ${missing === 1 ? 'credit' : 'credits'} unknown`;
}

interface PeriodColumnProps {
  period: PeriodItem;
  cards: RoadmapCardData[];
  today: string;
  selectedId: string | undefined;
  focused: boolean;
  onSelect(id: string): void;
  onEditPlacement(id: string): void;
  onChangeState(id: string, state: CommitmentState): void;
  onEditPeriod(period: PeriodItem): void;
  onCollapse?(): void;
}

function PeriodColumn({
  period,
  cards,
  today,
  selectedId,
  focused,
  onSelect,
  onEditPlacement,
  onChangeState,
  onEditPeriod,
  onCollapse,
}: PeriodColumnProps) {
  const status = isCurrent(period, today)
    ? 'current'
    : period.end_date < today
      ? 'ended'
      : 'future';
  return (
    <section
      className={`col ${status}${focused ? ' focused' : ''}`}
      aria-label={period.name}
      data-period-id={period.id}
      tabIndex={-1}
    >
      <header className="col-head">
        <h2>
          <button
            type="button"
            className="col-name"
            title={`Edit ${period.name}`}
            onClick={() => onEditPeriod(period)}
          >
            {period.name}
          </button>
        </h2>
        <span className="dates">{formatPeriodRange(period.start_date, period.end_date)}</span>
        {status === 'current' ? (
          <span className="current-mark">
            <i aria-hidden="true" />
            Current
          </span>
        ) : null}
        {onCollapse === undefined ? null : (
          <button
            type="button"
            className="collapse"
            aria-label={`Collapse ${period.name}`}
            onClick={onCollapse}
          >
            Collapse
          </button>
        )}
      </header>
      <div className="col-body">
        {cards.length === 0 ? (
          <p className="col-empty">Nothing placed</p>
        ) : (
          cards.map(({ commitment, notice }) => (
            <RoadmapCard
              key={commitment.id}
              commitment={commitment}
              notice={notice}
              periodId={period.id}
              selected={commitment.id === selectedId}
              onSelect={onSelect}
              onEditPlacement={onEditPlacement}
              onChangeState={onChangeState}
            />
          ))
        )}
      </div>
    </section>
  );
}

interface EndedStubProps {
  period: PeriodItem;
  count: number;
  onExpand(): void;
}

function EndedStub({ period, count, onExpand }: EndedStubProps) {
  return (
    <button
      type="button"
      className="ended-stub"
      aria-expanded="false"
      aria-label={`Expand ${period.name}`}
      onClick={onExpand}
    >
      <span className="stub-name">{period.name}</span>
      <span className="stub-count">
        <span className="num">{count}</span> {count === 1 ? 'notice' : 'notices'}
      </span>
    </button>
  );
}

interface RoadmapCardProps {
  commitment: CommitmentItem;
  notice: CardNotice | null;
  periodId: string | null;
  selected: boolean;
  onSelect(id: string): void;
  onEditPlacement(id: string): void;
  onChangeState(id: string, state: CommitmentState): void;
}

function RoadmapCard({
  commitment,
  notice,
  periodId,
  selected,
  onSelect,
  onEditPlacement,
  onChangeState,
}: RoadmapCardProps) {
  const otherPeriods = commitment.periods
    .filter((period) => period.id !== periodId)
    .map((period) => period.name);
  const noticeText =
    notice === null
      ? null
      : notice.kind === 'not_started'
        ? 'Not started'
        : `Unfinished · ${notice.periodName} ended`;

  return (
    <article
      className={`rcard state-${commitment.state}${selected ? ' selected' : ''}${notice === null ? '' : ' has-notice'}`}
    >
      <button
        type="button"
        className="rcard-open"
        aria-pressed={selected}
        onClick={() => onSelect(commitment.id)}
      >
        <span className="rcard-head">
          <span className="rcard-title">{commitment.title}</span>
          <span className={`state ${commitment.state}`}>
            {COMMITMENT_STATE_LABELS[commitment.state]}
          </span>
        </span>
        <span className="rcard-meta">
          <span className="type">{typeMarker(commitment)}</span>
          {commitment.workload === null ? null : (
            <span className="workload">{COMMITMENT_WORKLOAD_LABELS[commitment.workload]}</span>
          )}
        </span>
        {otherPeriods.length === 0 ? null : (
          <span className="same">Same commitment · also in {otherPeriods.join(', ')}</span>
        )}
      </button>
      {noticeText === null ? null : (
        <div className="notice">
          <span className="notice-text">{noticeText}</span>
          <div className="notice-actions">
            {commitment.state === 'active' ? null : (
              <button
                type="button"
                className="notice-action primary"
                onClick={() => onChangeState(commitment.id, 'active')}
              >
                Start
              </button>
            )}
            <button
              type="button"
              className="notice-action"
              onClick={() => onEditPlacement(commitment.id)}
            >
              Periods
            </button>
            <button
              type="button"
              className="notice-action"
              onClick={() => onChangeState(commitment.id, 'dropped')}
            >
              Drop
            </button>
          </div>
        </div>
      )}
    </article>
  );
}

async function readAll<T>(page: (cursor?: string) => Promise<Page<T>>): Promise<T[]> {
  const items: T[] = [];
  let cursor: string | undefined;
  for (;;) {
    const result = await page(cursor);
    if ('error' in result) throw new Error(result.error.message);
    items.push(...result.items);
    if (result.next_cursor === null) return items;
    cursor = result.next_cursor;
  }
}

function hasEndedLeftover(period: PeriodItem): boolean {
  return period.commitments.some((reference) => reference.notice === 'ended_leftover');
}

function isVisible(commitment: CommitmentItem | CommitmentSummary): boolean {
  return (
    commitment.state === 'planned' || commitment.state === 'active' || commitment.state === 'paused'
  );
}

function isCurrent(period: PeriodSummary, today: string): boolean {
  return period.start_date <= today && period.end_date >= today;
}
