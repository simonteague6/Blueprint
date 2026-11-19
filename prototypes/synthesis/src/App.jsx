// PROTOTYPE, throwaway. Blueprint Current Focus synthesis. State is in memory only.
import { useEffect, useMemo, useState } from 'react';
import {
  TODAY, fmtDay, toMs, daysBetween, untilLabel, monthName,
  goals, periods, periodById, isEnded, isCurrent, currentPeriod, windowPeriods,
  TYPE_LABEL, initialCommitments, periodNotices, initialResources, initialTopics, LEVEL_FILL,
} from './data.js';

const VARIANTS = {
  A: 'Blueprint, dark',
  B: 'Drafting paper',
  C: 'Drawing frame',
};
const VIEWS = [
  ['home', 'Focus'],
  ['roadmap', 'Roadmap'],
  ['resources', 'Resources'],
  ['knowledge', 'Knowledge'],
  ['goals', 'Goals'],
];

function readParams() {
  const p = new URLSearchParams(location.search);
  const variant = VARIANTS[p.get('variant')] ? p.get('variant') : 'A';
  const view = VIEWS.some(([v]) => v === p.get('view')) ? p.get('view') : 'home';
  return { variant, view, mode: p.get('mode') === 'projection' ? 'projection' : 'periods', res: p.get('res') };
}

function writeParams(s) {
  const p = new URLSearchParams();
  p.set('variant', s.variant);
  if (s.view !== 'home') p.set('view', s.view);
  if (s.view === 'roadmap' && s.mode === 'projection') p.set('mode', 'projection');
  history.replaceState(null, '', `${location.pathname}?${p}`);
}

export default function App() {
  const [nav, setNav] = useState(readParams);
  const [commitments, setCommitments] = useState(initialCommitments);
  const [openEnded, setOpenEnded] = useState(false);
  const go = (patch) => setNav((s) => ({ ...s, ...patch }));

  useEffect(() => {
    writeParams(nav);
    document.documentElement.dataset.variant = nav.variant;
  }, [nav]);

  useEffect(() => {
    const keys = Object.keys(VARIANTS);
    const onKey = (e) => {
      if (e.target.closest('input, select, textarea')) return;
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      setNav((s) => {
        const i = keys.indexOf(s.variant);
        const n = (i + (e.key === 'ArrowRight' ? 1 : -1) + keys.length) % keys.length;
        return { ...s, variant: keys[n] };
      });
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);

  const notices = useMemo(() => periodNotices(commitments), [commitments]);
  const update = (id, patch) => setCommitments((cs) => cs.map((c) => (c.id === id ? { ...c, ...patch } : c)));

  const openRoadmapAt = () => {
    setOpenEnded(true);
    go({ view: 'roadmap', mode: 'periods' });
  };

  return (
    <div className="app" data-view={nav.view}>
      {nav.variant === 'C' && <DrawingFrame />}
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
        {nav.view === 'home' && <Home commitments={commitments} notices={notices} onNotices={openRoadmapAt} />}
        {nav.view === 'roadmap' && (
          <Roadmap
            commitments={commitments} notices={notices} update={update}
            mode={nav.mode} setMode={(mode) => go({ mode })}
            openEnded={openEnded} setOpenEnded={setOpenEnded}
          />
        )}
        {nav.view === 'resources' && <Resources commitments={commitments} />}
        {nav.view === 'knowledge' && <Knowledge />}
        {nav.view === 'goals' && <Goals commitments={commitments} />}
      </main>

      <div className="corner">synthesis · claude-agent/opus</div>
      <Switcher variant={nav.variant} set={(variant) => go({ variant })} />
    </div>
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

const placementLabel = (c) => {
  if (!c.periods.length) return 'No period decided';
  return c.periods.map((id) => periodById(id).name).join(' + ');
};

function TypeMark({ c }) {
  return <span className="type">{c.type === 'university' ? c.code : TYPE_LABEL[c.type]}</span>;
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

function Home({ commitments, notices, onNotices }) {
  const active = commitments
    .filter((c) => c.state === 'active')
    .sort((a, b) => ((a.touched ?? '') < (b.touched ?? '') ? 1 : -1));
  return (
    <>
      <PeriodHeader notices={notices} onNotices={onNotices} />
      <section className="focus" aria-label="Active commitments">
        <h2 className="label">Active <span className="num">{active.length}</span></h2>
        <ol className="stack">
          {active.map((c) => (
            <li key={c.id} className="card">
              <div className="card-head">
                <h3>{c.title}</h3>
                <TypeMark c={c} />
              </div>
              {c.resume && <p className="resume">{c.resume}</p>}
              <div className="badges">
                <span className={`badge ${c.periods.length ? '' : 'undecided'}`}>{placementLabel(c)}</span>
                <Workload level={c.workload} />
                <span className="goals">{goalNames(c)}</span>
              </div>
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}

function PeriodHeader({ notices, onNotices }) {
  const cur = currentPeriod();
  const win = windowPeriods(2);
  const left = daysBetween(TODAY, cur.end);
  const endedWithLeftovers = periods.filter((p) => isEnded(p) && notices.some((n) => n.period.id === p.id));
  const shown = [...endedWithLeftovers, ...win];

  // Ended periods with leftovers show as a stub clipped to the left edge.
  const DAY = 86400000;
  const curStart = toMs(cur.start);
  const start = endedWithLeftovers.length ? curStart - 50 * DAY : Date.UTC(+cur.start.slice(0, 4), +cur.start.slice(5, 7) - 1, 1);
  const end = toMs(win[win.length - 1].end) + 7 * DAY;
  const pct = (iso) => Math.max(0, ((toMs(iso) - start) / (end - start)) * 100);

  const months = [];
  const firstTick = new Date(start);
  if (firstTick.getUTCDate() !== 1) firstTick.setUTCMonth(firstTick.getUTCMonth() + 1, 1);
  for (let d = firstTick; d.getTime() < end; d.setUTCMonth(d.getUTCMonth() + 1)) {
    months.push({ m: d.getUTCMonth(), y: d.getUTCFullYear(), at: ((d.getTime() - start) / (end - start)) * 100 });
  }
  const elapsed = (daysBetween(cur.start, TODAY) / daysBetween(cur.start, cur.end)) * 100;

  return (
    <section className="period" aria-label="Current period">
      <div className="period-title">
        <h1>{cur.name}</h1>
        <span className="dates">{fmtDay(cur.start)} – {fmtDay(cur.end)}</span>
        <span className="left"><span className="num">{left}</span> days left</span>
      </div>

      <div className="strip">
        <div className="months">
          {months.filter((m) => m.at < 94).map((m) => (
            <span key={`${m.y}-${m.m}`} style={{ left: `${m.at}%` }}>
              {monthName(m.m)}{m.m === 0 ? ` ’${String(m.y).slice(2)}` : ''}
            </span>
          ))}
        </div>
        <div className="lane">
          {months.map((m) => <i key={`t${m.y}-${m.m}`} className="tick" style={{ left: `${m.at}%` }} />)}
          {shown.map((p) => (
            <div
              key={p.id}
              className={`bar ${isCurrent(p) ? 'current' : isEnded(p) ? 'ended' : 'future'}`}
              style={{ left: `${pct(p.start)}%`, width: `${pct(p.end) - pct(p.start)}%`, '--elapsed': `${elapsed}%` }}
              title={`${p.name} · ${fmtDay(p.start)} – ${fmtDay(p.end)}`}
            >
              <span className="bar-name">{p.name}</span>
            </div>
          ))}
          <div className="today" style={{ left: `${pct(TODAY)}%` }}>
            <span>{fmtDay(TODAY)}</span>
          </div>
        </div>
        <div className="notes">
          {shown.map((p) => {
            const n = notices.filter((x) => x.period.id === p.id).length;
            const future = p.start > TODAY;
            if (!future && !n) return null;
            return (
              <span key={p.id} className="note-at" style={{ left: `${pct(p.start)}%` }}>
                {future ? (
                  <span className="num until">{untilLabel(p.start)}</span>
                ) : (
                  <button className="notice-count" onClick={onNotices}>{n} {n === 1 ? 'notice' : 'notices'}</button>
                )}
              </span>
            );
          })}
        </div>
      </div>
      <ul className="next-narrow">
        {win.slice(1).map((p) => <li key={p.id}>{p.name} <span className="num">{untilLabel(p.start)}</span></li>)}
      </ul>
    </section>
  );
}

/* ---------- Roadmap ---------- */

function Roadmap({ commitments, notices, update, mode, setMode, openEnded, setOpenEnded }) {
  const [hideUni, setHideUni] = useState(false);
  const win = windowPeriods(2);
  const visible = commitments.filter((c) => c.state !== 'dropped' && c.state !== 'completed' && !(hideUni && c.type === 'university'));
  const noticeFor = (c) => notices.find((n) => n.c.id === c.id);
  const ended = periods.filter((p) => isEnded(p) && notices.some((n) => n.period.id === p.id));
  const undecided = visible.filter((c) => c.periods.length === 0);
  const inPeriod = (p) => visible.filter((c) => c.periods.includes(p.id));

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
            <input type="checkbox" checked={hideUni} onChange={(e) => setHideUni(e.target.checked)} />
            <span className="switch" aria-hidden="true" />
            Hide university courses
          </label>
        )}
      </div>

      {mode === 'projection' ? <Projection commitments={commitments} /> : (
        <>
          <div className={`board ${ended.length ? 'has-ended' : ''} ${openEnded ? 'ended-open' : ''}`}>
            {ended.map((p) => {
              const items = inPeriod(p).filter((c) => noticeFor(c));
              return openEnded ? (
                <PeriodColumn key={p.id} p={p} items={items} noticeFor={noticeFor} update={update} win={win}
                  onCollapse={() => setOpenEnded(false)} />
              ) : (
                <button key={p.id} className="ended-stub" onClick={() => setOpenEnded(true)} aria-expanded="false">
                  <span className="stub-name">{p.name}</span>
                  <span className="stub-count"><span className="num">{items.length}</span> {items.length === 1 ? 'notice' : 'notices'}</span>
                </button>
              );
            })}
            {win.map((p) => <PeriodColumn key={p.id} p={p} items={inPeriod(p)} noticeFor={noticeFor} update={update} win={win} />)}
          </div>

          <section className="undecided-row" aria-label="No period decided">
            <h2 className="label">No period decided <span className="num">{undecided.length}</span></h2>
            <div className="undecided-grid">
              {undecided.map((c) => <RoadCard key={c.id} c={c} notice={noticeFor(c)} update={update} win={win} />)}
            </div>
          </section>
        </>
      )}
    </>
  );
}

function PeriodColumn({ p, items, noticeFor, update, win, onCollapse }) {
  const state = isCurrent(p) ? 'current' : isEnded(p) ? 'ended' : 'future';
  return (
    <section className={`col ${state}`} aria-label={p.name}>
      <header className="col-head">
        <h2>{p.name}</h2>
        <span className="dates">{fmtDay(p.start)} – {fmtDay(p.end)}</span>
        {onCollapse && <button className="link" onClick={onCollapse} aria-label={`Collapse ${p.name}`}>Hide</button>}
      </header>
      <div className="col-body">
        {items.length === 0 && <p className="empty">Nothing placed</p>}
        {items.map((c) => <RoadCard key={c.id} c={c} notice={noticeFor(c)} update={update} win={win} />)}
      </div>
    </section>
  );
}

function RoadCard({ c, notice, update, win }) {
  const moveTargets = [...win.filter((p) => !c.periods.includes(p.id)), null];
  return (
    <article className={`rcard state-${c.state} ${notice ? 'has-notice' : ''}`}>
      <div className="rcard-head">
        <h3>{c.title}</h3>
        {c.state !== 'planned' && <span className={`state ${c.state}`}>{c.state === 'active' ? 'Active' : 'Paused'}</span>}
      </div>
      <div className="rcard-meta">
        <TypeMark c={c} />
        <Workload level={c.workload} />
      </div>
      {notice && (
        <div className="notice">
          <span className="notice-text">
            {notice.kind === 'not-started' ? 'Not started' : `Unfinished · ${notice.period.name} ended`}
          </span>
          <div className="notice-actions">
            {c.state !== 'active' && <button className="btn primary" onClick={() => update(c.id, { state: 'active', touched: TODAY })}>Start</button>}
            <span className="select-wrap"><select
              className="btn" value="" aria-label={`Move ${c.title}`}
              onChange={(e) => update(c.id, { periods: e.target.value === 'none' ? [] : [e.target.value] })}
            >
              <option value="" disabled>Move</option>
              {moveTargets.map((p) => <option key={p ? p.id : 'none'} value={p ? p.id : 'none'}>{p ? p.name : 'No period decided'}</option>)}
            </select></span>
            <button className="btn" onClick={() => update(c.id, { state: 'dropped' })}>Drop</button>
          </div>
        </div>
      )}
    </article>
  );
}

function Projection({ commitments }) {
  const uni = commitments.filter((c) => c.type === 'university' && c.state !== 'dropped');
  const sems = periods.filter((p) => !isEnded(p) && uni.some((c) => c.periods.includes(p.id)));
  const total = uni.filter((c) => c.periods.some((id) => sems.some((s) => s.id === id))).reduce((n, c) => n + c.credits, 0);
  return (
    <div className="projection">
      <div className="proj-grid">
        {sems.map((p) => {
          const items = uni.filter((c) => c.periods.includes(p.id));
          const cr = items.reduce((n, c) => n + c.credits, 0);
          return (
            <section key={p.id} className={`proj-col ${isCurrent(p) ? 'current' : ''}`} aria-label={p.name}>
              <header className="col-head">
                <h2>{p.name}</h2>
                <span className="dates"><span className="num">{cr}</span> cr</span>
              </header>
              <ul>
                {items.map((c) => (
                  <li key={c.id}>
                    <span className="code">{c.code}</span>
                    <span className="ptitle">{c.title}</span>
                    <span className="num cr">{c.credits}</span>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
      <p className="proj-total"><span className="num">{total}</span> credits across {sems.length} semesters</p>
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
        {r.evaluation ? (
          <>
            <h3 className="label">Evaluation <span className="num">{fmtDay(r.evaluation.date)}</span></h3>
            <dl className="facts eval-dl">
              {r.evaluation.rows.map(([k, v]) => (
                <div key={k} className="frow"><dt>{k}</dt><dd>{v}</dd></div>
              ))}
            </dl>
          </>
        ) : null}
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

/* ---------- Goals (stub) ---------- */

function Goals({ commitments }) {
  return (
    <section className="goals-view" aria-label="Goals">
      <h1 className="label">Goals <span className="num">{goals.length}</span></h1>
      <ul className="goal-list">
        {goals.map((g) => {
          const cs = commitments.filter((c) => c.goals.includes(g.id) && c.state !== 'dropped');
          const active = cs.filter((c) => c.state === 'active').length;
          return (
            <li key={g.id} className="card goal">
              <h3>{g.title}</h3>
              <div className="goal-meta">
                <span>By <span className="num">{g.target}</span></span>
                <span><span className="num">{cs.length}</span> commitments · <span className="num">{active}</span> active</span>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
