// PROTOTYPE, throwaway. Roadmap overlap and shared-state exploration.
// State is in memory only. Variant A is the approved look.
// Goals view: three layouts switchable via ?view=goals&layout=A|B|C
// (A sheets, B ledger, C board), on the approved dark-blue variant.
import { useEffect, useMemo, useState } from 'react';
import {
  DATES, SCENARIOS, makeScenario, fmtDay, toMs, daysBetween, untilLabel, monthName,
  goals, careerDirection, TYPE_LABEL, initialResources, initialTopics, LEVEL_FILL,
  periodNotices, isEnded, isCurrent, currentPeriods, windowPeriods,
} from './data.js';

const VARIANTS = {
  A: 'Blueprint, dark',
  B: 'Drafting paper',
  C: 'Drawing frame',
};
const GOAL_LAYOUTS = {
  A: 'Sheets',
  B: 'Ledger',
  C: 'Board',
};
const SMART_FIELDS = [
  ['specific', 'Specific outcome'],
  ['measurable', 'Measurable success'],
  ['achievable', 'Achievable scope'],
  ['relevant', 'Relevance'],
  ['timeframe', 'Target timeframe'],
];
const VIEWS = [
  ['home', 'Focus'],
  ['roadmap', 'Roadmap'],
  ['resources', 'Resources'],
  ['knowledge', 'Knowledge'],
  ['goals', 'Goals'],
];
const DATE_STEPS = [
  { id: 'before', label: 'Before', short: '15 Oct' },
  { id: 'during', label: 'During', short: '19 Nov' },
  { id: 'after', label: 'After', short: '5 Dec' },
  { id: 'gap', label: 'Gap', short: '18 Aug' },
];
const DATE_NOTES = {
  before: '15 Oct 2026 · before November starts; Fall 2026 is three weeks in.',
  during: '19 Nov 2026 · inside Fall 2026 and, when present, November 2026.',
  after: '5 Dec 2026 · November has ended; Fall 2026 is still running.',
  gap: '18 Aug 2026 · between periods, so no period is current.',
};
const STATE_OPTIONS = [
  ['planned', 'Planned'],
  ['active', 'Active'],
  ['paused', 'Paused'],
  ['completed', 'Completed'],
  ['dropped', 'Dropped'],
];
const STATE_LABEL = Object.fromEntries(STATE_OPTIONS);

function readParams() {
  const p = new URLSearchParams(location.search);
  const variant = VARIANTS[p.get('variant')] ? p.get('variant') : 'A';
  const view = VIEWS.some(([v]) => v === p.get('view')) ? p.get('view') : 'home';
  const layout = GOAL_LAYOUTS[p.get('layout')] ? p.get('layout') : 'A';
  return { variant, view, layout, mode: p.get('mode') === 'projection' ? 'projection' : 'periods' };
}

function writeParams(s) {
  const p = new URLSearchParams();
  p.set('variant', s.variant);
  if (s.view !== 'home') p.set('view', s.view);
  if (s.view === 'goals') p.set('layout', s.layout);
  if (s.view === 'roadmap' && s.mode === 'projection') p.set('mode', 'projection');
  history.replaceState(null, '', `${location.pathname}?${p}`);
}

const listNames = (list) => list.map((p) => p.name).join(', ');
const shortPeriodName = (name) => {
  const monthYear = name.match(/^([A-Z][a-z]+) (\d{4})$/);
  if (monthYear) return monthYear[1].slice(0, 3);
  if (name === 'Winter break') return 'Winter';
  return name;
};
const placementNames = (c, periods) =>
  c.periods
    .map((id) => periods.find((p) => p.id === id)?.name)
    .filter(Boolean);
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function selectable(id, onSelect, selected) {
  return {
    role: 'button',
    tabIndex: 0,
    'aria-pressed': selected,
    onClick: () => onSelect(id),
    onKeyDown: (e) => {
      if (e.target !== e.currentTarget) return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        onSelect(id);
      }
    },
  };
}

export default function App() {
  const [nav, setNav] = useState(readParams);
  const [demo, setDemo] = useState(() => ({
    ...makeScenario('overlap', DATES.during), selectedId: null, selectedPeriodId: null,
  }));
  const [hideUni, setHideUni] = useState(false);
  const [openEnded, setOpenEnded] = useState(false);
  const [selectedGoalId, setSelectedGoalId] = useState(null);
  const [lastChange, setLastChange] = useState(
    'Loaded Overlap at 19 Nov 2026. November 2026 (1–30 Nov) sits inside Fall 2026; both are current. CS 2124 and Club record-store app now appear in both Fall and November.'
  );

  const { scenario, periods, commitments, today, selectedId, selectedPeriodId } = demo;
  const selected = commitments.find((c) => c.id === selectedId) ?? null;
  const selectedPeriod = periods.find((p) => p.id === selectedPeriodId) ?? null;
  const selectedGoal = goals.find((g) => g.id === selectedGoalId) ?? null;
  const notices = useMemo(() => periodNotices(commitments, periods, today), [commitments, periods, today]);
  const current = useMemo(() => currentPeriods(today, periods), [today, periods]);
  const visible = useMemo(() => windowPeriods(today, periods, 2), [today, periods]);
  const projectionPeriods = useMemo(
    () => periods.filter(
      (p) => p.university && !isEnded(p, today) && commitments.some(
        (c) => c.type === 'university' && c.state !== 'dropped' && c.periods.includes(p.id)
      )
    ),
    [periods, today, commitments]
  );
  const panelVisible = nav.view === 'roadmap' && nav.mode === 'projection' ? projectionPeriods : visible;

  useEffect(() => {
    writeParams(nav);
    document.documentElement.dataset.variant = nav.variant;
  }, [nav]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.target.closest('input, select, textarea, button')) return;
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      setNav((s) => {
        const goalLayout = s.view === 'goals';
        const list = Object.keys(goalLayout ? GOAL_LAYOUTS : VARIANTS);
        const key = goalLayout ? 'layout' : 'variant';
        const i = list.indexOf(s[key]);
        const n = (i + (e.key === 'ArrowRight' ? 1 : -1) + list.length) % list.length;
        return { ...s, [key]: list[n] };
      });
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (!selectedId && !selectedPeriodId && !selectedGoalId) return;
    const onKey = (e) => {
      if (e.key === 'Escape') {
        setDemo((d) => ({ ...d, selectedId: null, selectedPeriodId: null }));
        setSelectedGoalId(null);
      }
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [selectedId, selectedPeriodId, selectedGoalId]);

  const go = (patch) => {
    if (patch.layout || (patch.view && patch.view !== 'goals')) setSelectedGoalId(null);
    setNav((s) => ({ ...s, ...patch }));
  };

  const changeScenario = (id) => {
    const next = makeScenario(id, today);
    setDemo({ ...next, selectedId: null, selectedPeriodId: null });
    setOpenEnded(false);
    const nextCurrent = currentPeriods(today, next.periods);
    const nextVisible = windowPeriods(today, next.periods, 2);
    setLastChange(
      id === 'overlap'
        ? `Loaded Overlap at ${fmtDay(today)} 2026. Added November 2026 (1–30 Nov) inside Fall 2026 and placed CS 2124 + Club record-store app there. Current: ${listNames(nextCurrent) || 'none'}; visible: ${listNames(nextVisible)}.`
        : `Loaded No overlap at ${fmtDay(today)} 2026. Removed November 2026; one period is current at a time. Current: ${listNames(nextCurrent) || 'none'}; visible: ${listNames(nextVisible)}.`
    );
  };

  const changeDate = (key) => {
    const iso = DATES[key];
    const nextCurrent = currentPeriods(iso, periods);
    const nextVisible = windowPeriods(iso, periods, 2);
    const nextNotices = periodNotices(commitments, periods, iso);
    const nov = periods.find((p) => p.id === 'nov26');
    let msg = `${DATE_STEPS.find((d) => d.id === key).label} → ${fmtDay(iso)} 2026. Current: ${listNames(nextCurrent) || 'none'}. Visible: ${listNames(nextVisible) || 'none'}.`;
    if (nov && isEnded(nov, iso) && !nextVisible.some((p) => p.id === 'nov26')) {
      const n = nextNotices.filter((x) => x.period.id === 'nov26').length;
      msg += n
        ? ` November 2026 ended and holds ${plural(n, 'notice')}, so it stays as a stub.`
        : ' November 2026 ended with no notices, so its column leaves the window.';
    }
    if (!nextCurrent.length) {
      msg += ' No period contains today; Home shows the no-current header and still lists active commitments.';
    }
    setDemo((d) => ({ ...d, today: iso }));
    setLastChange(msg);
  };

  const resetDemo = () => {
    const next = makeScenario(scenario, DATES.during);
    setDemo({ ...next, selectedId: null, selectedPeriodId: null });
    setOpenEnded(false);
    setHideUni(false);
    setLastChange(`Reset ${SCENARIOS[scenario].label} to 19 Nov 2026. Cleared selection, hide state and edits.`);
  };

  const selectCommitment = (id) => {
    const c = commitments.find((x) => x.id === id);
    if (!c) return;
    const names = placementNames(c, periods);
    setSelectedGoalId(null);
    setDemo((d) => ({ ...d, selectedId: id, selectedPeriodId: null }));
    setLastChange(
      `Selected ${c.title} (${c.id}) · ${c.state} · ${plural(c.periods.length, 'placement')}${names.length ? ` (${names.join(', ')})` : ''}. Every visible appearance is highlighted.`
    );
  };

  const selectPeriod = (id) => {
    const p = periods.find((x) => x.id === id);
    if (!p) return;
    setSelectedGoalId(null);
    setDemo((d) => ({ ...d, selectedId: null, selectedPeriodId: id }));
    setLastChange(
      `Selected period ${p.name} · ${p.university ? 'marked' : 'not marked'} as a university period.`
    );
  };

  const selectGoal = (id) => {
    const g = goals.find((x) => x.id === id);
    if (!g) return;
    setDemo((d) => ({ ...d, selectedId: null, selectedPeriodId: null }));
    setSelectedGoalId(id);
  };

  const closeEditor = () => {
    setDemo((d) => ({ ...d, selectedId: null, selectedPeriodId: null }));
    setSelectedGoalId(null);
  };

  const updateState = (id, state) => {
    const c = commitments.find((x) => x.id === id);
    if (!c) return;
    const nextCommitments = commitments.map((x) => (x.id === id ? { ...x, state } : x));
    const nextNotices = periodNotices(nextCommitments, periods, today).filter((n) => n.c.id === id);
    const noticeText = nextNotices.length
      ? `${plural(nextNotices.length, 'notice')}: ${nextNotices.map((n) => n.period.name).join(', ')}.`
      : 'No notices.';
    let msg = `${c.title} → ${STATE_LABEL[state] ?? state}. `;
    if (state === 'active') msg += `Added to Current Focus and Roadmap; ${noticeText}`;
    else if (state === 'planned') msg += `Removed from Current Focus; stays on Roadmap; ${noticeText}`;
    else if (state === 'paused') msg += `Removed from Current Focus; stays on Roadmap; ${noticeText}`;
    else if (state === 'completed') {
      msg += 'Removed from Current Focus and Roadmap.';
      if (c.type === 'university') msg += ' Completed course stays in projection.';
    } else if (state === 'dropped') {
      msg += 'Removed from Current Focus and Roadmap.';
      if (c.type === 'university') msg += ' Removed from projection.';
      msg += ' Placements are kept.';
    }
    // Every transition is allowed and placements are never narrowed by state.
    setDemo((d) => ({ ...d, commitments: nextCommitments }));
    setLastChange(msg);
  };

  const saveCommitment = (id, patch) => {
    const c = commitments.find((x) => x.id === id);
    if (!c) return;
    const nextCommitments = commitments.map((x) => (x.id === id ? { ...x, ...patch } : x));
    const nextNotices = periodNotices(nextCommitments, periods, today).filter((n) => n.c.id === id);
    const nextPeriods = patch.periods ?? c.periods;
    const periodsChanged = nextPeriods.length !== c.periods.length
      || nextPeriods.some((id) => !c.periods.includes(id));
    const appears = nextPeriods.filter((periodId) => visible.some((p) => p.id === periodId)).length;
    const changes = [];
    if ('code' in patch && (patch.code ?? '') !== (c.code ?? '')) {
      changes.push(patch.code ? `code ${patch.code}` : 'code cleared');
    }
    if ('credits' in patch && patch.credits !== c.credits) {
      changes.push(patch.credits === null ? 'credits unknown' : `credits ${patch.credits}`);
    }
    if ('workload' in patch && (patch.workload ?? null) !== (c.workload ?? null)) {
      changes.push(patch.workload ? `workload ${patch.workload}` : 'workload unknown');
    }
    if (periodsChanged) {
      changes.push(`${plural(nextPeriods.length, 'placement')}; appears in ${appears} visible column${appears === 1 ? '' : 's'}`);
    }
    const markedIds = (ids) => ids.filter((periodId) => {
      const p = periods.find((x) => x.id === periodId);
      return p?.university && !isEnded(p, today);
    }).sort().join(',');
    const inMarked = c.periods.some((periodId) => {
      const p = periods.find((x) => x.id === periodId);
      return p?.university && !isEnded(p, today);
    });
    const projectionChanged = c.type === 'university' && c.state !== 'dropped' && (
      markedIds(c.periods) !== markedIds(nextPeriods)
      || ((('code' in patch) || ('credits' in patch)) && inMarked)
    );
    const projectionText = c.type !== 'university'
      ? 'Projection unchanged.'
      : projectionChanged ? 'Projection updated.' : 'Projection unchanged.';
    const noticeText = periodsChanged
      ? nextNotices.length
        ? `Notices: ${nextNotices.map((n) => n.period.name).join(', ')}.`
        : 'No notices.'
      : '';
    setDemo((d) => ({ ...d, commitments: nextCommitments }));
    setLastChange(
      `${c.title} saved: ${changes.length ? changes.join(' · ') : 'no changes'}. ${projectionText} ${noticeText}`
    );
  };

  const toggleUniversityPeriod = (id) => {
    const p = periods.find((x) => x.id === id);
    if (!p) return;
    const university = !p.university;
    const nextPeriods = periods.map((x) => (x.id === id ? { ...x, university } : x));
    const nextSems = nextPeriods.filter(
      (q) => q.university && !isEnded(q, today) && commitments.some(
        (c) => c.type === 'university' && c.state !== 'dropped' && c.periods.includes(q.id)
      )
    );
    setDemo((d) => ({ ...d, periods: nextPeriods }));
    setLastChange(
      `${p.name} ${university ? 'marked' : 'unmarked'} as a university period. Course placements are unchanged. University projection now lists ${plural(nextSems.length, 'period')}.`
    );
  };

  const toggleHideUni = () => {
    const visibleIds = visible.map((p) => p.id);
    const hidden = commitments.filter(
      (c) => c.type === 'university' && c.state !== 'dropped' && c.state !== 'completed'
        && (c.periods.length === 0 || c.periods.some((id) => visibleIds.includes(id)))
    ).length;
    setHideUni((v) => !v);
    setLastChange(
      !hideUni
        ? `Hid ${plural(hidden, 'university course')} from the visible Periods columns. Records, placements and University projection are unchanged.`
        : 'Showing university courses in Periods again. No records changed.'
    );
  };

  const openRoadmapAt = () => {
    setOpenEnded(true);
    go({ view: 'roadmap', mode: 'periods' });
  };

  return (
    <div className="app" data-view={nav.view} data-goal-layout={nav.layout}>
      {nav.variant === 'C' && <DrawingFrame />}

      {nav.view !== 'goals' && (
        <DemoPanel
          scenario={scenario}
          today={today}
          selected={selected}
          selectedPeriod={selectedPeriod}
          current={current}
          visible={panelVisible}
          view={nav.view}
          mode={nav.mode}
          hideUni={hideUni}
          lastChange={lastChange}
          periods={periods}
          onScenario={changeScenario}
          onDate={changeDate}
          onReset={resetDemo}
        />
      )}

      <header className="top">
        <span className="mark" aria-label="Blueprint">
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
            <rect x="1.5" y="1.5" width="13" height="13" fill="none" stroke="currentColor" />
            <path d="M1.5 6.5h13M6.5 6.5v8" stroke="currentColor" fill="none" />
          </svg>
          Blueprint
        </span>
        <nav className="tabs">
          {VIEWS.map(([id, label]) => (
            <button key={id} className="tab" aria-current={nav.view === id ? 'page' : undefined} onClick={() => go({ view: id })}>
              {label}
            </button>
          ))}
        </nav>
      </header>

      <main className={`view view-${nav.view}`}>
        {nav.view === 'home' && (
          <Home
            commitments={commitments} notices={notices} periods={periods} today={today}
            selectedId={selectedId} onSelect={selectCommitment} onNotices={openRoadmapAt}
          />
        )}
        {nav.view === 'roadmap' && (
          <Roadmap
            commitments={commitments} notices={notices} periods={periods} today={today}
            selectedId={selectedId} onSelect={selectCommitment} onEditPeriod={selectPeriod}
            mode={nav.mode} setMode={(mode) => go({ mode })}
            hideUni={hideUni} onHideUni={toggleHideUni}
            openEnded={openEnded} setOpenEnded={setOpenEnded}
            updateState={updateState}
          />
        )}
        {nav.view === 'resources' && <Resources commitments={commitments} />}
        {nav.view === 'knowledge' && <Knowledge />}
        {nav.view === 'goals' && (
          <Goals
            commitments={commitments} layout={nav.layout}
            selectedId={selectedId} onSelect={selectCommitment} onOpenGoal={selectGoal}
          />
        )}
      </main>

      {selectedGoal ? (
        <GoalDetail
          g={selectedGoal} commitments={commitments} selectedId={selectedId}
          onClose={closeEditor} onSelect={selectCommitment}
        />
      ) : selectedPeriod ? (
        <PeriodEditor
          p={selectedPeriod} commitments={commitments}
          onClose={closeEditor} onToggleUniversity={toggleUniversityPeriod}
        />
      ) : selected ? (
        <CommitmentEditor
          key={selected.id} c={selected} periods={periods}
          onClose={closeEditor} onState={updateState} onSave={saveCommitment}
        />
      ) : null}

      <div className="corner">synthesis · claude-agent/opus</div>
      <Switcher variant={nav.variant} set={(variant) => go({ variant })} />
      {nav.view === 'goals' && (
        <GoalsSwitcher layout={nav.layout} set={(layout) => go({ layout })} />
      )}
    </div>
  );
}

/* ---------- prototype controls ---------- */

function DemoPanel({
  scenario, today, selected, selectedPeriod, current, visible, view, mode, hideUni, lastChange, periods,
  onScenario, onDate, onReset,
}) {
  const missing = selected
    ? selected.periods.filter((id) => !periods.some((p) => p.id === id))
    : [];
  return (
    <section className="demo" aria-label="Prototype controls">
      <header className="demo-head">
        <span className="demo-kicker"><i aria-hidden="true" /> Prototype controls</span>
        <span className="demo-sub">In-memory state · fixture data, not verified</span>
        <button className="btn demo-reset" onClick={onReset}>Reset</button>
      </header>

      <div className="demo-controls">
        <div className="demo-control">
          <span className="demo-label">Scenario</span>
          <div className="segmented" role="tablist" aria-label="Overlap scenario">
            {Object.values(SCENARIOS).map((s) => (
              <button
                key={s.id} role="tab" aria-selected={scenario === s.id}
                onClick={() => onScenario(s.id)}
              >
                {s.label}
              </button>
            ))}
          </div>
          <p className="demo-desc">{SCENARIOS[scenario].note}</p>
        </div>

        <div className="demo-control">
          <span className="demo-label">Date</span>
          <div className="segmented date-steps" role="tablist" aria-label="Demo date">
            {DATE_STEPS.map((d) => (
              <button
                key={d.id} role="tab" aria-selected={today === DATES[d.id]}
                onClick={() => onDate(d.id)} title={DATE_NOTES[d.id]}
              >
                {d.label}<span className="date-short">{d.short}</span>
              </button>
            ))}
          </div>
          <p className="demo-desc">{DATE_NOTES[DATE_STEPS.find((d) => today === DATES[d.id])?.id ?? 'during']}</p>
        </div>
      </div>

      <div className="demo-readout">
        <div className="demo-changed">
          <span className="demo-label">What changed</span>
          <p aria-live="polite">{lastChange}</p>
        </div>
        <dl className="demo-state">
          <div>
            <dt>Selected</dt>
            <dd>{selected ? `${selected.id} · ${selected.state} · ${selected.periods.join(', ') || 'no periods'}` : 'none'}</dd>
          </div>
          <div><dt>Current</dt><dd>{listNames(current) || 'none'}</dd></div>
          <div><dt>Visible</dt><dd>{listNames(visible) || 'none'}</dd></div>
          <div><dt>View</dt><dd>{VIEWS.find(([id]) => id === view)?.[1] ?? view}{view === 'roadmap' && mode === 'projection' ? ' · projection' : ''}{view === 'roadmap' && mode === 'periods' && hideUni ? ' · Periods uni hidden' : ''}</dd></div>
          {selectedPeriod && (
            <div><dt>Period</dt><dd>{selectedPeriod.id} · {selectedPeriod.university ? 'university' : 'not university'}</dd></div>
          )}
          {missing.length > 0 && <div><dt>Missing</dt><dd>{missing.join(', ')}</dd></div>}
        </dl>
      </div>

      <p className="demo-hint">Click a card or projection row to edit it; click a period heading to edit the period. One record stays highlighted in every column.</p>
    </section>
  );
}

/* ---------- commitment editor ---------- */

const draftFrom = (c) => ({
  code: c.code ?? '',
  credits: Number.isFinite(c.credits) ? String(c.credits) : '',
  workload: c.workload ?? '',
  periods: [...c.periods],
});

function CommitmentEditor({ c, periods, onClose, onState, onSave }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(() => draftFrom(c));
  const isUni = c.type === 'university';
  const placedNames = placementNames(c, periods);
  const missing = c.periods.filter((id) => !periods.some((p) => p.id === id));

  const beginEdit = () => {
    setDraft(draftFrom(c));
    setEditing(true);
  };
  const cancelEdit = () => {
    setDraft(draftFrom(c));
    setEditing(false);
  };
  const toggleDraftPeriod = (id) => {
    setDraft((d) => ({
      ...d,
      periods: d.periods.includes(id) ? d.periods.filter((x) => x !== id) : [...d.periods, id],
    }));
  };
  const saveEdit = () => {
    const credits = draft.credits.trim() === '' ? null : Number(draft.credits);
    const patch = {
      periods: draft.periods,
      workload: draft.workload || null,
    };
    if (isUni) {
      patch.code = draft.code.trim();
      patch.credits = Number.isFinite(credits) ? credits : null;
    }
    onSave(c.id, patch);
    setEditing(false);
  };

  return (
    <aside className="editor" aria-label={`${c.title} detail`}>
      <header className="editor-head">
        <span className="label">Commitment</span>
        <div className="editor-actions">
          {!editing && (
            <button className="pencil-btn" onClick={beginEdit} aria-label="Edit commitment" title="Edit commitment">
              <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
                <path d="M10.6 2.4l3 3L6 13H3v-3l7.6-7.6zM9.4 3.6l3 3" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
              </svg>
            </button>
          )}
          <button className="editor-close" onClick={onClose} aria-label="Close detail">×</button>
        </div>
      </header>

      <h2>{c.title}</h2>
      <div className="editor-meta">
        <TypeMark c={c} />
        <Workload level={c.workload} />
        <StateChip c={c} />
      </div>
      {isUni && (
        <p className="editor-credits">
          {Number.isFinite(c.credits) ? <><span className="num">{c.credits}</span> credits</> : 'Credits unknown'}
        </p>
      )}

      <div className="editor-field">
        <label className="editor-label" htmlFor={`state-${c.id}`}>State</label>
        <select
          id={`state-${c.id}`} className="state-select" value={c.state}
          onChange={(e) => onState(c.id, e.target.value)}
        >
          {STATE_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </div>

      {!editing ? (
        <p className="editor-periods">
          <span>Periods</span> {placedNames.length ? placedNames.join(', ') : 'No period decided'}
        </p>
      ) : (
        <>
          {isUni && (
            <div className="editor-field">
              <span className="editor-label">Course details</span>
              <div className="meta-grid">
                <label className="meta-field">
                  <span>Course code</span>
                  <input type="text" value={draft.code} placeholder="Unknown" onChange={(e) => setDraft((d) => ({ ...d, code: e.target.value }))} />
                </label>
                <label className="meta-field">
                  <span>Credits</span>
                  <input type="number" min="0" step="1" value={draft.credits} placeholder="Unknown" onChange={(e) => setDraft((d) => ({ ...d, credits: e.target.value }))} />
                </label>
                <label className="meta-field span-2">
                  <span>Workload</span>
                  <select value={draft.workload} onChange={(e) => setDraft((d) => ({ ...d, workload: e.target.value }))}>
                    <option value="">Unknown</option>
                    <option value="light">Light</option>
                    <option value="medium">Medium</option>
                    <option value="heavy">Heavy</option>
                  </select>
                </label>
              </div>
            </div>
          )}

          {!isUni && (
            <div className="editor-field">
              <span className="editor-label">Details</span>
              <label className="meta-field">
                <span>Workload</span>
                <select value={draft.workload} onChange={(e) => setDraft((d) => ({ ...d, workload: e.target.value }))}>
                  <option value="">Unknown</option>
                  <option value="light">Light</option>
                  <option value="medium">Medium</option>
                  <option value="heavy">Heavy</option>
                </select>
              </label>
            </div>
          )}

          <div className="editor-field">
            <span className="editor-label">Periods <span className="num">{draft.periods.length}</span></span>
            <div className="check-list">
              {periods.map((p) => (
                <label className="check" key={p.id}>
                  <input
                    type="checkbox" checked={draft.periods.includes(p.id)}
                    onChange={() => toggleDraftPeriod(p.id)}
                  />
                  <span className="check-name">{p.name}</span>
                  <span className="dates">{fmtDay(p.start)} – {fmtDay(p.end)}</span>
                </label>
              ))}
            </div>
          </div>

          {missing.length > 0 && (
            <p className="editor-warn">Missing periods kept but not shown: {missing.join(', ')}.</p>
          )}

          <div className="edit-actions">
            <button className="btn" onClick={cancelEdit}>Cancel</button>
            <button className="btn primary" onClick={saveEdit}>Save</button>
          </div>
        </>
      )}
    </aside>
  );
}

function PeriodEditor({ p, commitments, onClose, onToggleUniversity }) {
  const uniCount = commitments.filter(
    (c) => c.type === 'university' && c.state !== 'dropped' && c.periods.includes(p.id)
  ).length;
  const range = `${fmtDay(p.start)} ${p.start.slice(0, 4)} – ${fmtDay(p.end)} ${p.end.slice(0, 4)}`;

  return (
    <aside className="editor period-editor" aria-label={`${p.name} period`}>
      <header className="editor-head">
        <span className="label">Period</span>
        <button className="editor-close" onClick={onClose} aria-label="Close period">×</button>
      </header>
      <h2>{p.name}</h2>
      <p className="editor-range">{range}</p>

      <div className="editor-field">
        <div className="meta-head">
          <span className="editor-label">University period</span>
        </div>
        <label className="check period-check">
          <input
            type="checkbox" checked={!!p.university}
            onChange={() => onToggleUniversity(p.id)}
          />
          <span className="check-name">Mark as a university period</span>
        </label>
        <p className="editor-note">Projection lists marked periods that hold university courses. Placement alone does not mark a period.</p>
      </div>

      <p className="editor-note">{plural(uniCount, 'university course')} placed in this period.</p>
    </aside>
  );
}

/* ---------- shared bits ---------- */

function Switcher({ variant, set }) {
  const keys = Object.keys(VARIANTS);
  const i = keys.indexOf(variant);
  const step = (d) => set(keys[(i + d + keys.length) % keys.length]);
  return (
    <div className="switcher" role="group" aria-label="Prototype variant">
      <button onClick={() => step(-1)} aria-label="Previous variant">←</button>
      <span><b>{variant}</b> {VARIANTS[variant]}</span>
      <button onClick={() => step(1)} aria-label="Next variant">→</button>
    </div>
  );
}

function DrawingFrame() {
  return (
    <div className="frame" aria-hidden="true">
      <div className="frame-top">{[1, 2, 3, 4, 5, 6, 7, 8].map((n) => <span key={n}>{n}</span>)}</div>
      <div className="frame-side">{['A', 'B', 'C', 'D', 'E'].map((n) => <span key={n}>{n}</span>)}</div>
    </div>
  );
}

const placementLabel = (c, periods) => {
  const names = placementNames(c, periods);
  if (names.length) return names.join(' + ');
  return c.periods.length ? 'Missing period' : 'No period decided';
};

function TypeMark({ c }) {
  return (
    <span className="type">
      {c.type === 'university' ? (c.code || 'No code') : TYPE_LABEL[c.type]}
    </span>
  );
}

function StateChip({ c }) {
  if (!STATE_LABEL[c.state]) return null;
  return <span className={`state ${c.state}`}>{STATE_LABEL[c.state]}</span>;
}

function Workload({ level }) {
  const n = { light: 1, medium: 2, heavy: 3 }[level] ?? 0;
  return (
    <span className="workload">
      <span className="bars" aria-hidden="true">
        {[1, 2, 3].map((i) => <i key={i} className={i <= n ? 'on' : ''} />)}
      </span>
      {level ? level[0].toUpperCase() + level.slice(1) : '—'}
    </span>
  );
}

const goalNames = (c) => (c.goals.length ? c.goals.map((g) => goals.find((x) => x.id === g).short).join(' · ') : '—');

/* ---------- Home ---------- */

function Home({ commitments, notices, periods, today, selectedId, onSelect, onNotices }) {
  const active = commitments
    .filter((c) => c.state === 'active')
    .sort((a, b) => ((a.touched ?? '') < (b.touched ?? '') ? 1 : -1));
  return (
    <>
      <PeriodHeader notices={notices} periods={periods} today={today} onNotices={onNotices} />
      <section className="focus" aria-label="Active commitments">
        <h2 className="label">Active <span className="num">{active.length}</span></h2>
        <ol className="stack">
          {active.map((c) => {
            const selected = c.id === selectedId;
            return (
              <li key={c.id}>
                <article className={`card ${selected ? 'selected' : ''}`} {...selectable(c.id, onSelect, selected)}>
                  <div className="card-head">
                    <h3>{c.title}</h3>
                    <TypeMark c={c} />
                  </div>
                  {c.resume && <p className="resume">{c.resume}</p>}
                  <div className="badges">
                    <span className={`badge ${c.periods.length ? '' : 'undecided'}`}>{placementLabel(c, periods)}</span>
                    <Workload level={c.workload} />
                    <span className="goals">{goalNames(c)}</span>
                  </div>
                </article>
              </li>
            );
          })}
        </ol>
      </section>
    </>
  );
}

function PeriodHeader({ notices, periods, today, onNotices }) {
  const current = currentPeriods(today, periods);
  const win = windowPeriods(today, periods, 2);
  const endedWithLeftovers = periods.filter((p) => isEnded(p, today) && notices.some((n) => n.period.id === p.id));
  const shown = [...endedWithLeftovers, ...win].filter(
    (p, i, all) => all.findIndex((x) => x.id === p.id) === i
  );
  const future = win.filter((p) => p.start > today);

  if (!shown.length) {
    return (
      <section className="period" aria-label="Period">
        <div className="period-title"><h1>No periods</h1><span className="dates">{fmtDay(today)} 2026</span></div>
        <p className="period-empty">No periods in this window. Active commitments still show below.</p>
      </section>
    );
  }

  return (
    <section className="period" aria-label="Current periods">
      <div className="period-heads">
        {current.length === 0 ? (
          <div className="period-title">
            <h1>No current period</h1>
            <span className="dates">{fmtDay(today)} 2026</span>
          </div>
        ) : current.map((p, i) => (
          <div className={`period-title ${i > 0 ? 'sub' : ''}`} key={p.id}>
            {i > 0 && <span className="also-current">also current</span>}
            {i === 0 ? <h1>{p.name}</h1> : <h2>{p.name}</h2>}
            <span className="dates">{fmtDay(p.start)} – {fmtDay(p.end)}</span>
            <span className="left"><span className="num">{daysBetween(today, p.end)}</span> days left</span>
          </div>
        ))}
      </div>
      {current.length === 0 && (
        <p className="period-empty">No period contains today. Active commitments still show below.</p>
      )}

      <PeriodStrip shown={shown} notices={notices} today={today} onNotices={onNotices} />
      <ul className="next-narrow">
        {future.map((p) => <li key={p.id}>{p.name} <span className="num">{untilLabel(p.start, today)}</span></li>)}
      </ul>
    </section>
  );
}

function PeriodStrip({ shown, notices = [], today, onNotices, showNotes = true }) {
  if (!shown.length) return null;

  const DAY = 86400000;
  const min = Math.min(...shown.map((p) => toMs(p.start)), toMs(today));
  const max = Math.max(...shown.map((p) => toMs(p.end)), toMs(today));
  const minDate = new Date(min);
  const maxDate = new Date(max);
  const start = Date.UTC(minDate.getUTCFullYear(), minDate.getUTCMonth(), 1);
  const end = Date.UTC(maxDate.getUTCFullYear(), maxDate.getUTCMonth() + 1, 1) + 7 * DAY;
  const pct = (iso) => Math.max(0, Math.min(100, ((toMs(iso) - start) / (end - start)) * 100));

  const months = [];
  const tick = new Date(start);
  while (tick.getTime() < end) {
    months.push({
      m: tick.getUTCMonth(),
      y: tick.getUTCFullYear(),
      at: ((tick.getTime() - start) / (end - start)) * 100,
    });
    tick.setUTCMonth(tick.getUTCMonth() + 1, 1);
  }

  // Greedy lane packing: a bar joins the first lane whose latest bar has ended.
  const lanes = [];
  [...shown]
    .sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : a.end < b.end ? -1 : 1))
    .forEach((p) => {
      const lane = lanes.find((l) => l[l.length - 1].end < p.start);
      if (lane) lane.push(p);
      else lanes.push([p]);
    });

  return (
    <div className="strip">
      <div className="plot">
        <div className="months" aria-hidden="true">
          {months.filter((m) => m.at < 94).map((m) => (
            <span key={`${m.y}-${m.m}`} style={{ left: `${m.at}%` }}>
              {monthName(m.m)}{m.m === 0 ? ` ’${String(m.y).slice(2)}` : ''}
            </span>
          ))}
        </div>
        <div className="lanes">
          {lanes.map((lane, i) => (
            <div className="lane" key={i}>
              {lane.map((p) => {
                const state = isCurrent(p, today) ? 'current' : isEnded(p, today) ? 'ended' : 'future';
                const width = pct(p.end) - pct(p.start);
                const elapsed = isCurrent(p, today)
                  ? Math.max(0, Math.min(100, (daysBetween(p.start, today) / daysBetween(p.start, p.end)) * 100))
                  : 0;
                const wide = width >= 11;
                const label = wide ? p.name : shortPeriodName(p.name);
                return (
                  <div
                    key={p.id}
                    className={`bar ${state} ${wide ? '' : 'short'}`}
                    style={{
                      left: `${pct(p.start)}%`, width: `calc(${width}% - 1px)`,
                      '--elapsed': `${elapsed}%`,
                    }}
                    title={`${p.name} · ${fmtDay(p.start)} – ${fmtDay(p.end)}`}
                  >
                    <span className="bar-name">{label}</span>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
        <div className="ticks" aria-hidden="true">
          {months.map((m) => <i key={`t${m.y}-${m.m}`} style={{ left: `${m.at}%` }} />)}
        </div>
        <div className="today" style={{ left: `${pct(today)}%` }} title={`Today · ${fmtDay(today)} 2026`}>
          <span className="sr-only">Today {fmtDay(today)}</span>
        </div>
      </div>
      {showNotes && (
        <div className="notes">
          {shown.map((p) => {
            const n = notices.filter((x) => x.period.id === p.id).length;
            const futurePeriod = p.start > today;
            if (!futurePeriod && !n) return null;
            return (
              <span key={p.id} className="note-at" style={{ left: `${pct(p.start)}%` }}>
                {futurePeriod ? (
                  <span className="num until">{untilLabel(p.start, today)}</span>
                ) : (
                  <button className="notice-count" onClick={onNotices}>{n} {n === 1 ? 'notice' : 'notices'}</button>
                )}
              </span>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* ---------- Roadmap ---------- */

function Roadmap({
  commitments, notices, periods, today, selectedId, onSelect, onEditPeriod,
  mode, setMode, hideUni, onHideUni, openEnded, setOpenEnded, updateState,
}) {
  const win = windowPeriods(today, periods, 2);
  const visible = commitments.filter(
    (c) => c.state !== 'dropped' && c.state !== 'completed' && !(hideUni && c.type === 'university')
  );
  const noticeFor = (c, periodId) =>
    notices.find((n) => n.c.id === c.id && (!periodId || n.period.id === periodId));
  const ended = periods.filter(
    (p) => isEnded(p, today) && notices.some(
      (n) => n.period.id === p.id && visible.some((c) => c.id === n.c.id)
    )
  );
  const placedInKnown = (c) => c.periods.some((id) => periods.some((p) => p.id === id));
  const undecided = visible.filter((c) => !placedInKnown(c));
  const inPeriod = (p) => visible.filter((c) => c.periods.includes(p.id));
  const current = currentPeriods(today, periods);
  const stripShown = [...ended, ...win].filter((p, i, all) => all.findIndex((x) => x.id === p.id) === i);
  const template = [
    ...ended.map(() => (openEnded ? 'minmax(0, 1fr)' : '96px')),
    ...win.map(() => 'minmax(0, 1fr)'),
  ].join(' ');

  return (
    <>
      <h1 className="sr-only">Roadmap</h1>
      <div className="toolbar">
        <div className="segmented" role="tablist">
          <button role="tab" aria-selected={mode === 'periods'} onClick={() => setMode('periods')}>Periods</button>
          <button role="tab" aria-selected={mode === 'projection'} onClick={() => setMode('projection')}>University projection</button>
        </div>
        {mode === 'periods' && (
          <label className="toggle">
            <input type="checkbox" checked={hideUni} onChange={onHideUni} />
            <span className="switch" aria-hidden="true" />
            Hide university courses
          </label>
        )}
      </div>

      {mode === 'projection' ? (
        <Projection
          commitments={commitments} periods={periods} today={today}
          selectedId={selectedId} onSelect={onSelect} onEditPeriod={onEditPeriod}
        />
      ) : (
        <>
          {stripShown.length > 0 && (
            <section className="roadmap-timeline" aria-label="Period timeline">
              <div className="roadmap-timeline-head">
                <span className="label">Timeline</span>
                <span className="rule-note">all current + next 2</span>
                <span className="window-count">{plural(current.length, 'current period')} · {win.length} in window</span>
              </div>
              <PeriodStrip shown={stripShown} notices={notices} today={today} showNotes={false} />
            </section>
          )}

          {hideUni && (
            <p className="view-only-note">
              View only · university courses hidden here; records and University projection unchanged.
            </p>
          )}

          {!template ? (
            <p className="empty-window">No periods in this window. Move the date or switch scenario.</p>
          ) : (
            <div
              className={`board ${ended.length ? 'has-ended' : ''} ${openEnded ? 'ended-open' : ''}`}
              style={{ '--board-template': template }}
            >
              {ended.map((p) => {
                const items = inPeriod(p).filter((c) => noticeFor(c, p.id));
                return openEnded ? (
                  <PeriodColumn
                    key={p.id} p={p} items={items} noticeFor={(c) => noticeFor(c, p.id)}
                    updateState={updateState} selectedId={selectedId} onSelect={onSelect}
                    today={today} periods={periods} onEditPeriod={onEditPeriod}
                    onCollapse={() => setOpenEnded(false)}
                  />
                ) : (
                  <button key={p.id} className="ended-stub" onClick={() => setOpenEnded(true)} aria-expanded="false">
                    <span className="stub-name">{p.name}</span>
                    <span className="stub-count"><span className="num">{items.length}</span> {items.length === 1 ? 'notice' : 'notices'}</span>
                  </button>
                );
              })}
              {win.map((p) => (
                <PeriodColumn
                  key={p.id} p={p} items={inPeriod(p)} noticeFor={(c) => noticeFor(c, p.id)}
                  updateState={updateState} selectedId={selectedId} onSelect={onSelect}
                  today={today} periods={periods} onEditPeriod={onEditPeriod}
                />
              ))}
            </div>
          )}

          <section className="undecided-row" aria-label="No period decided">
            <h2 className="label">No period decided <span className="num">{undecided.length}</span></h2>
            <div className="undecided-grid">
              {undecided.map((c) => (
                <RoadCard
                  key={c.id} c={c} period={null} notice={null} updateState={updateState}
                  periods={periods} selectedId={selectedId} onSelect={onSelect}
                />
              ))}
            </div>
          </section>
        </>
      )}
    </>
  );
}

function PeriodColumn({ p, items, noticeFor, updateState, selectedId, onSelect, today, periods, onEditPeriod, onCollapse }) {
  const state = isCurrent(p, today) ? 'current' : isEnded(p, today) ? 'ended' : 'future';
  return (
    <section className={`col ${state}`} aria-label={p.name}>
      <header className="col-head">
        <h2><button className="col-name" onClick={() => onEditPeriod(p.id)} title={`Edit ${p.name}`}>{p.name}</button></h2>
        <span className="dates">{fmtDay(p.start)} – {fmtDay(p.end)}</span>
        {state === 'current' && <span className="current-mark"><i aria-hidden="true" />Current</span>}
        {onCollapse && <button className="link" onClick={onCollapse} aria-label={`Collapse ${p.name}`}>Hide</button>}
      </header>
      <div className="col-body">
        {items.length === 0 && <p className="empty">Nothing placed</p>}
        {items.map((c) => (
          <RoadCard
            key={c.id} c={c} period={p} notice={noticeFor(c)} updateState={updateState}
            periods={periods} selectedId={selectedId} onSelect={onSelect}
          />
        ))}
      </div>
    </section>
  );
}

function RoadCard({ c, period, notice, updateState, periods, selectedId, onSelect }) {
  const selected = c.id === selectedId;
  const otherPeriods = c.periods
    .filter((id) => id !== period?.id)
    .map((id) => periods.find((p) => p.id === id))
    .filter(Boolean);
  return (
    <article className={`rcard state-${c.state} ${notice ? 'has-notice' : ''} ${selected ? 'selected' : ''}`} {...selectable(c.id, onSelect, selected)}>
      <div className="rcard-head">
        <h3>{c.title}</h3>
        <StateChip c={c} />
      </div>
      <div className="rcard-meta">
        <TypeMark c={c} />
        <Workload level={c.workload} />
      </div>
      {notice && (
        <div className="notice" onClick={(e) => e.stopPropagation()}>
          <span className="notice-text">
            {notice.kind === 'not-started' ? 'Not started' : `Unfinished · ${notice.period.name} ended`}
          </span>
          <div className="notice-actions">
            {c.state !== 'active' && <button className="btn primary" onClick={() => updateState(c.id, 'active')}>Start</button>}
            <button className="btn" onClick={() => onSelect(c.id)}>Periods</button>
            <button className="btn" onClick={() => updateState(c.id, 'dropped')}>Drop</button>
          </div>
        </div>
      )}
      {otherPeriods.length > 0 && (
        <p className="same">
          Same commitment · also in {otherPeriods.map((p) => p.name).join(', ')}
        </p>
      )}
    </article>
  );
}

function Projection({ commitments, periods, today, selectedId, onSelect, onEditPeriod }) {
  const uni = commitments.filter(
    (c) => c.type === 'university' && c.state !== 'dropped'
  );
  const sems = periods.filter(
    (p) => p.university && !isEnded(p, today) && uni.some((c) => c.periods.includes(p.id))
  );
  const counted = uni.filter((c) => c.periods.some((id) => sems.some((s) => s.id === id)));
  const total = counted.reduce((n, c) => n + (Number.isFinite(c.credits) ? c.credits : 0), 0);
  const unknownTotal = counted.some((c) => !Number.isFinite(c.credits));
  const multi = uni
    .map((c) => ({ c, ids: c.periods.filter((id) => sems.some((s) => s.id === id)) }))
    .filter((x) => x.ids.length > 1);

  if (!sems.length) {
    return <p className="empty-window">No university courses in marked university periods. Change the date, mark a period, or switch scenario.</p>;
  }

  return (
    <div className="projection">
      <div className="proj-summary">
        <div className="proj-notes">
          <p className="proj-scope">Marked university periods only · edit at a period heading.</p>
          {multi.length > 0 && (
            <p className="proj-note">
              {multi.map(({ c, ids }) => (
                `${c.code || 'No code'} (${ids.map((id) => periods.find((p) => p.id === id)?.name).join(' + ')})`
              )).join(', ')}: per-period credits include each placement, the grand total counts each record once.
            </p>
          )}
          {unknownTotal && (
            <p className="proj-note">Credits marked — are unknown and excluded from totals.</p>
          )}
        </div>
        <p className="proj-total">
          <span className="num">{total}</span>{unknownTotal ? ' + unknown' : ''} credits across {plural(sems.length, 'period')}
        </p>
      </div>
      <div className="proj-grid" style={{ '--proj-cols': sems.length }}>
        {sems.map((p) => {
          const items = uni.filter((c) => c.periods.includes(p.id));
          const cr = items.reduce((n, c) => n + (Number.isFinite(c.credits) ? c.credits : 0), 0);
          const unknown = items.some((c) => !Number.isFinite(c.credits));
          const current = isCurrent(p, today);
          return (
            <section key={p.id} className={`proj-col ${current ? 'current' : ''}`} aria-label={p.name}>
              <header className="col-head">
                <h2><button className="col-name" onClick={() => onEditPeriod(p.id)} title={`Edit ${p.name}`}>{p.name}</button></h2>
                <span className="dates"><span className="num">{cr}</span> cr{unknown ? ' + ?' : ''}</span>
                {current && <span className="current-mark"><i aria-hidden="true" />Current</span>}
              </header>
              <ul>
                {items.map((c) => (
                  <li key={c.id}>
                    <button
                      className={`proj-row ${c.id === selectedId ? 'selected' : ''}`}
                      onClick={() => onSelect(c.id)}
                      aria-pressed={c.id === selectedId}
                    >
                      <span className="code">{c.code || 'No code'}</span>
                      <span className="ptitle">{c.title}</span>
                      <span className={`num cr ${Number.isFinite(c.credits) ? '' : 'unknown'}`}>
                        {Number.isFinite(c.credits) ? c.credits : '—'}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}

/* ---------- Resources ---------- */

function Resources({ commitments }) {
  const [sel, setSel] = useState(initialResources[0].id);
  const r = initialResources.find((x) => x.id === sel);
  const linked = r.linked && commitments.find((c) => c.id === r.linked);
  return (
    <div className="md">
      <section className="md-list" aria-label="Resources">
        <h1 className="label">Resources <span className="num">{initialResources.length}</span></h1>
        <ul>
          {initialResources.map((x) => (
            <li key={x.id}>
              <button className="rrow" aria-current={x.id === sel ? 'true' : undefined} onClick={() => setSel(x.id)}>
                <span className="rname">
                  <span className="rtitle">{x.title}</span>
                  <span className="domain">{x.domain}</span>
                </span>
                <span className="num saved">{fmtDay(x.saved)}</span>
                <span className={`eval ${x.evaluation ? 'yes' : 'no'}`}>{x.evaluation ? 'Evaluated' : 'Not evaluated'}</span>
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section className="md-detail" aria-label={r.title}>
        <h2>{r.title}</h2>
        <a className="domain link-out" href={`https://${r.domain}`} target="_blank" rel="noreferrer">{r.domain} ↗</a>
        <p className="note">{r.note}</p>
        <dl className="facts">
          <dt>Saved</dt><dd className="num">{fmtDay(r.saved)} 2026</dd>
          <dt>Commitment</dt><dd>{linked ? `${linked.title} · ${linked.state}` : '—'}</dd>
        </dl>
        {r.evaluation && (
          <>
            <h3 className="label">Evaluation <span className="num">{fmtDay(r.evaluation.date)}</span></h3>
            <dl className="facts eval-dl">
              {r.evaluation.rows.map(([k, v]) => (
                <div key={k} className="frow"><dt>{k}</dt><dd>{v}</dd></div>
              ))}
            </dl>
          </>
        )}
      </section>
    </div>
  );
}

/* ---------- Knowledge ---------- */

function Knowledge() {
  const [open, setOpen] = useState({});
  const count = initialTopics.reduce((n, t) => n + 1 + t.children.length, 0);
  return (
    <section className="knowledge" aria-label="Knowledge">
      <h1 className="label">Topics <span className="num">{count}</span></h1>
      <ul className="outline">
        {initialTopics.map((t) => (
          <li key={t.id}>
            <TopicRow t={t} depth={0} open={!!open[t.id]} toggle={() => setOpen((o) => ({ ...o, [t.id]: !o[t.id] }))} />
            {open[t.id] && t.children.length > 0 && (
              <ul>{t.children.map((c) => <li key={c.id}><TopicRow t={c} depth={1} /></li>)}</ul>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function TopicRow({ t, depth, open, toggle }) {
  const kids = t.children?.length ?? 0;
  const lvl = t.level;
  return (
    <div className={`trow depth-${depth}`}>
      {kids > 0 ? (
        <button className="caret" aria-expanded={open} onClick={toggle} aria-label={`${open ? 'Collapse' : 'Expand'} ${t.name}`}>
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M3 1.5 7 5 3 8.5" fill="none" stroke="currentColor" strokeWidth="1.5" /></svg>
        </button>
      ) : <span className="caret-gap" />}
      <span className="tname">
        {t.name}
        {kids > 0 && !open && <span className="kids num">{kids}</span>}
      </span>
      {lvl ? (
        <span className={`rating lvl-${lvl}`}>
          <span className="meter" aria-hidden="true">
            {[1, 2, 3, 4].map((i) => <i key={i} className={i <= LEVEL_FILL[lvl] ? 'on' : ''} />)}
          </span>
          <span className="lvl-word">{lvl[0].toUpperCase() + lvl.slice(1)}</span>
        </span>
      ) : (
        <span className="rating unreported">Unreported</span>
      )}
    </div>
  );
}

/* ---------- Goals ---------- */

function Goals({ commitments, layout, selectedId, onSelect, onOpenGoal }) {
  const goalCommitments = (id) =>
    commitments.filter((c) => c.goals.includes(id) && c.state !== 'dropped');
  const shared = { commitments, goalCommitments, selectedId, onSelect };

  return (
    <>
      <h1 className="sr-only">Goals</h1>
      {layout === 'A' && <GoalSheets {...shared} />}
      {layout === 'B' && <GoalLedger {...shared} />}
      {layout === 'C' && <GoalBoard {...shared} onOpenGoal={onOpenGoal} />}
    </>
  );
}

function DirectionBlock({ className = '' }) {
  return (
    <section className={`direction ${className}`} aria-label="Career direction">
      <span className="direction-label">Career direction</span>
      <p>{careerDirection}</p>
    </section>
  );
}

function SmartList({ g }) {
  return (
    <dl className="smart">
      {SMART_FIELDS.map(([key, label]) => (
        <div className="smart-row" key={key}>
          <dt>{label}</dt>
          <dd>{g.smart[key]}</dd>
        </div>
      ))}
    </dl>
  );
}

function GoalCommitments({ items, selectedId, onSelect, roomy = false }) {
  if (!items.length) return <p className="goal-empty">No commitments linked yet.</p>;
  return (
    <ul className={`goal-commitments ${roomy ? 'roomy' : ''}`}>
      {items.map((c) => (
        <li key={c.id}>
          <button
            className={`goal-commitment ${roomy ? 'roomy' : ''} ${c.id === selectedId ? 'selected' : ''}`}
            onClick={() => onSelect(c.id)}
            aria-pressed={c.id === selectedId}
          >
            <span className="gc-main">
              <span className="gc-title">{c.title}</span>
              {roomy && (
                <span className="gc-sub">
                  {c.code ? `${c.code} · ` : ''}
                  {TYPE_LABEL[c.type]}
                  {c.goals.length > 1 ? ` · shared by ${c.goals.length} goals` : ''}
                </span>
              )}
            </span>
            {roomy ? <Workload level={c.workload} /> : <TypeMark c={c} />}
            <StateChip c={c} />
          </button>
        </li>
      ))}
    </ul>
  );
}

/* A — sheets: read one goal at a time, commitments always in view. */

function GoalSheets({ commitments, goalCommitments, selectedId, onSelect }) {
  const [open, setOpen] = useState(() => ({ [goals[0].id]: true }));
  const toggle = (id) => setOpen((o) => ({ ...o, [id]: !o[id] }));

  return (
    <div className="goal-sheets">
      <DirectionBlock />
      <ol className="goal-sheet-list">
        {goals.map((g) => {
          const cs = goalCommitments(g.id);
          const expanded = !!open[g.id];
          return (
            <li key={g.id}>
              <article className={`goal-sheet ${expanded ? 'open' : ''}`}>
                <button
                  className="goal-sheet-head" onClick={() => toggle(g.id)}
                  aria-expanded={expanded}
                >
                  <span className="goal-sheet-title">
                    <h2>{g.title}</h2>
                    {!expanded && <span className="goal-time">{g.smart.timeframe}</span>}
                  </span>
                  <span className="goal-count">
                    <span className="num">{cs.length}</span> {cs.length === 1 ? 'commitment' : 'commitments'}
                  </span>
                  <span className="sheet-caret" aria-hidden="true">{expanded ? '−' : '+'}</span>
                </button>

                {expanded ? (
                  <SmartList g={g} />
                ) : (
                  <p className="goal-success">
                    <span>Success</span> {g.smart.measurable}
                  </p>
                )}

                <GoalCommitments items={cs} selectedId={selectedId} onSelect={onSelect} />
              </article>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/* B — ledger: goals in a rail, one detail pane; direction is the first rail entry. */

function GoalLedger({ commitments, goalCommitments, selectedId, onSelect }) {
  const [picked, setPicked] = useState(goals[0].id);
  const g = goals.find((x) => x.id === picked);
  const cs = g ? goalCommitments(g.id) : [];

  return (
    <div className="ledger">
      <section className="ledger-rail" aria-label="Goals">
        <button
          className={`ledger-row direction-row ${picked === 'direction' ? 'selected' : ''}`}
          onClick={() => setPicked('direction')}
        >
          <span className="lr-title">Career direction</span>
          <span className="lr-meta">{careerDirection ? 'Optional · set' : 'Optional · not set'}</span>
        </button>
        <ul>
          {goals.map((x) => {
            const items = goalCommitments(x.id);
            return (
              <li key={x.id}>
                <button
                  className={`ledger-row ${picked === x.id ? 'selected' : ''}`}
                  onClick={() => setPicked(x.id)}
                >
                  <span className="lr-title">{x.title}</span>
                  <span className="lr-meta">
                    <span className="num">{items.length}</span> · {x.smart.timeframe}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="ledger-detail" aria-label="Goal detail">
        {picked === 'direction' ? (
          <div className="goal-detail">
            <span className="label">Career direction</span>
            <p className="direction-text">{careerDirection || 'Not set.'}</p>
            <p className="goal-note">Optional. Goals do not need one.</p>
          </div>
        ) : (
          <div className="goal-detail">
            <header>
              <h2>{g.title}</h2>
              <span className="goal-time">{g.smart.timeframe}</span>
            </header>
            <SmartList g={g} />
            <h3 className="label">Commitments <span className="num">{cs.length}</span></h3>
            <GoalCommitments items={cs} selectedId={selectedId} onSelect={onSelect} roomy />
          </div>
        )}
      </section>
    </div>
  );
}

/* C — board: goals as columns, shared commitments repeat, standalone lane at the end. */

function GoalBoard({ commitments, goalCommitments, selectedId, onSelect, onOpenGoal }) {
  const unlinked = commitments.filter((c) => c.goals.length === 0 && c.state !== 'dropped');

  return (
    <div className="board-view">
      <DirectionBlock className="direction-band" />
      <div className="goal-board">
        {goals.map((g) => {
          const cs = goalCommitments(g.id);
          return (
            <section className="goal-col" key={g.id} aria-label={g.title}>
              <header>
                <button className="goal-col-title" onClick={() => onOpenGoal(g.id)} title="Open goal detail">
                  {g.title}
                </button>
                <span className="goal-time">{g.smart.timeframe}</span>
              </header>
              <p className="goal-col-count">
                <span className="num">{cs.length}</span> {cs.length === 1 ? 'commitment' : 'commitments'}
              </p>
              <div className="goal-col-body">
                {cs.length ? cs.map((c) => (
                  <GoalBoardCard key={c.id} c={c} selectedId={selectedId} onSelect={onSelect} />
                )) : <p className="goal-empty">No commitments yet.</p>}
              </div>
            </section>
          );
        })}

        <section className="goal-col unlinked" aria-label="Standalone commitments">
          <header>
            <span className="goal-col-title static">No goal yet</span>
            <span className="goal-time">Standalone commitments</span>
          </header>
          <p className="goal-col-count">
            <span className="num">{unlinked.length}</span> {unlinked.length === 1 ? 'commitment' : 'commitments'}
          </p>
          <div className="goal-col-body">
            {unlinked.map((c) => (
              <GoalBoardCard key={c.id} c={c} selectedId={selectedId} onSelect={onSelect} />
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}

function GoalBoardCard({ c, selectedId, onSelect }) {
  return (
    <button
      className={`board-card ${c.id === selectedId ? 'selected' : ''}`}
      onClick={() => onSelect(c.id)}
      aria-pressed={c.id === selectedId}
    >
      <span className="bc-title">{c.title}</span>
      <span className="bc-meta">
        <TypeMark c={c} />
        <StateChip c={c} />
      </span>
    </button>
  );
}

function GoalDetail({ g, commitments, selectedId, onClose, onSelect }) {
  const cs = commitments.filter((c) => c.goals.includes(g.id) && c.state !== 'dropped');
  return (
    <aside className="editor goal-drawer" aria-label={`${g.title} detail`}>
      <header className="editor-head">
        <span className="label">Goal</span>
        <button className="editor-close" onClick={onClose} aria-label="Close goal detail">×</button>
      </header>
      <h2>{g.title}</h2>
      <p className="goal-time">{g.smart.timeframe}</p>
      <SmartList g={g} />
      <div className="editor-field">
        <span className="editor-label">Commitments <span className="num">{cs.length}</span></span>
        <GoalCommitments items={cs} selectedId={selectedId} onSelect={onSelect} roomy />
      </div>
    </aside>
  );
}

function GoalsSwitcher({ layout, set }) {
  const keys = Object.keys(GOAL_LAYOUTS);
  const i = keys.indexOf(layout);
  const step = (d) => set(keys[(i + d + keys.length) % keys.length]);
  return (
    <div className="switcher goals-switcher" role="group" aria-label="Goals layout variant">
      <button onClick={() => step(-1)} aria-label="Previous goals layout">←</button>
      <span><b>{layout}</b> {GOAL_LAYOUTS[layout]}</span>
      <button onClick={() => step(1)} aria-label="Next goals layout">→</button>
    </div>
  );
}
