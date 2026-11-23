import { z } from 'zod';

const DATE_SHAPE = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * A real local calendar day: exactly YYYY-MM-DD, year 0001-9999, with a valid
 * month and day including leap years. Every date field uses this one rule.
 */
export function isCalendarDate(value: string): boolean {
  const match = DATE_SHAPE.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1 || year > 9999) return false;
  if (month < 1 || month > 12 || day < 1) return false;
  const leapYear = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const daysInMonth = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
  return day <= daysInMonth;
}

/** Boundary schema for one calendar-date field. */
export function calendarDate(field: string, message?: string) {
  return z
    .string()
    .refine(isCalendarDate, message ?? `${field} must be a real calendar date in YYYY-MM-DD form`);
}
