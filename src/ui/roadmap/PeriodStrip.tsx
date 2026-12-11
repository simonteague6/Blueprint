import { useEffect, useRef, type CSSProperties } from 'react';
import type { PeriodSummary } from '../../operations/types.js';

const DAY = 86_400_000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function toMs(iso: string): number {
  return Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));
}

function daysBetween(from: string, to: string): number {
  return Math.round((toMs(to) - toMs(from)) / DAY);
}

function dayLabel(iso: string): string {
  return `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]}`;
}

/** Bars too narrow for the full name fall back to a shorter form the prototype used. */
function shortPeriodName(name: string): string {
  const monthYear = /^([A-Z][a-z]+) (\d{4})$/.exec(name);
  if (monthYear) return monthYear[1].slice(0, 3);
  const firstWord = name.split(' ')[0];
  return firstWord.length < name.length ? firstWord : name;
}

export interface PeriodStripProps {
  periods: readonly PeriodSummary[];
  today: string;
  onSelectPeriod?: (id: string) => void;
}

/**
 * The timeline strip: one lane per overlapping group, clamped month ticks, and a
 * today marker over the reviewed window. Ended leftovers stay on the strip.
 */
export function PeriodStrip({ periods, today, onSelectPeriod }: PeriodStripProps) {
  const plot = useRef<HTMLDivElement>(null);
  const marker = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const viewport = plot.current?.parentElement;
    if (viewport && marker.current) {
      viewport.scrollLeft = marker.current.offsetLeft - viewport.clientWidth / 2;
    }
  }, [today, periods.length]);
  if (periods.length === 0) return null;

  const min = Math.min(...periods.map((period) => toMs(period.start_date)), toMs(today));
  const max = Math.max(...periods.map((period) => toMs(period.end_date)), toMs(today));
  const minDate = new Date(min);
  const maxDate = new Date(max);
  const start = Date.UTC(minDate.getUTCFullYear(), minDate.getUTCMonth(), 1);
  const end = Date.UTC(maxDate.getUTCFullYear(), maxDate.getUTCMonth() + 1, 1) + 7 * DAY;
  const span = end - start;
  const pct = (iso: string) => Math.max(0, Math.min(100, ((toMs(iso) - start) / span) * 100));

  const months: Array<{ month: number; year: number; at: number }> = [];
  const tick = new Date(start);
  while (tick.getTime() < end) {
    months.push({
      month: tick.getUTCMonth(),
      year: tick.getUTCFullYear(),
      at: ((tick.getTime() - start) / span) * 100,
    });
    tick.setUTCMonth(tick.getUTCMonth() + 1, 1);
  }

  // Greedy lane packing: a bar joins the first lane whose latest bar has ended.
  const lanes: PeriodSummary[][] = [];
  [...periods].sort(comparePeriods).forEach((period) => {
    const lane = lanes.find(
      (candidate) => candidate[candidate.length - 1].end_date < period.start_date,
    );
    if (lane === undefined) lanes.push([period]);
    else lane.push(period);
  });

  return (
    <section className="roadmap-timeline" aria-label="Period timeline">
      <div className="plot-window">
        <div className="plot" ref={plot} style={{ minWidth: Math.min(2600, months.length * 54) }}>
          <div className="months" aria-hidden="true">
            {months
              .filter(
                (month, index) => month.at < 97 && index % Math.ceil(months.length / 48) === 0,
              )
              .map((month) => (
                <span key={`${month.year}-${month.month}`} style={{ left: `${month.at}%` }}>
                  {MONTHS[month.month]}
                  {month.month === 0 ? ` ’${String(month.year).slice(2)}` : ''}
                </span>
              ))}
          </div>
          <div className="lanes">
            {lanes.map((lane) => (
              <div className="lane" key={lane[0].id}>
                {lane.map((period) => {
                  const state =
                    period.start_date <= today && period.end_date >= today
                      ? 'current'
                      : period.end_date < today
                        ? 'ended'
                        : 'future';
                  const width = pct(period.end_date) - pct(period.start_date) + (DAY / span) * 100;
                  const elapsed =
                    state === 'current'
                      ? Math.max(
                          0,
                          Math.min(
                            100,
                            (daysBetween(period.start_date, today) /
                              Math.max(1, daysBetween(period.start_date, period.end_date))) *
                              100,
                          ),
                        )
                      : 0;
                  const wide = width >= 11;
                  const label = wide ? period.name : shortPeriodName(period.name);
                  return (
                    <a
                      key={period.id}
                      href={`/roadmap?period=${encodeURIComponent(period.id)}`}
                      aria-label={`View period: ${period.name}`}
                      onClick={(event) => {
                        if (
                          !onSelectPeriod ||
                          event.metaKey ||
                          event.ctrlKey ||
                          event.shiftKey ||
                          event.altKey
                        )
                          return;
                        event.preventDefault();
                        onSelectPeriod(period.id);
                      }}
                      className={`bar ${state}${wide ? '' : ' short'}`}
                      style={
                        {
                          left: `${pct(period.start_date)}%`,
                          width: `calc(${width}% - 1px)`,
                          '--elapsed': `${elapsed}%`,
                        } as CSSProperties
                      }
                      title={`${period.name} · ${dayLabel(period.start_date)} to ${dayLabel(period.end_date)}`}
                    >
                      <span className="bar-name">{label}</span>
                    </a>
                  );
                })}
              </div>
            ))}
          </div>
          <div className="ticks" aria-hidden="true">
            {months.map((month) => (
              <i key={`t${month.year}-${month.month}`} style={{ left: `${month.at}%` }} />
            ))}
          </div>
          <div
            ref={marker}
            className="today"
            style={{ left: `${pct(today)}%` }}
            title={`Today · ${dayLabel(today)}`}
          >
            <span className="sr-only">Today {dayLabel(today)}</span>
          </div>
        </div>
      </div>
    </section>
  );
}

export function comparePeriods(
  left: Pick<PeriodSummary, 'name' | 'id' | 'start_date'>,
  right: Pick<PeriodSummary, 'name' | 'id' | 'start_date'>,
): number {
  if (left.start_date !== right.start_date) return left.start_date < right.start_date ? -1 : 1;
  if (left.name !== right.name) return left.name < right.name ? -1 : 1;
  return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
}
