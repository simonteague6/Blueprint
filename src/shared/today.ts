/** The learner's local calendar day, as YYYY-MM-DD, with no time or timezone conversion. */
export type LocalDate = string;

export type Today = () => LocalDate;

export function localToday(now: Date = new Date()): LocalDate {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export const systemToday: Today = () => localToday();

/** A fixed clock for tests and for reads that must agree within one response. */
export function fixedToday(date: LocalDate): Today {
  return () => date;
}
