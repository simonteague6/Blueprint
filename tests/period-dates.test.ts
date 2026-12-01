import { describe, expect, it } from 'vite-plus/test';
import { formatPeriodDate, formatPeriodRange } from '../src/ui/periods/dates.js';

describe('period dates', () => {
  it('writes a readable date with an ordinal day', () => {
    expect(formatPeriodDate('2026-08-24')).toBe('August 24th 2026');
    expect(formatPeriodDate('2026-12-11')).toBe('December 11th 2026');
  });

  it('uses the ordinal suffixes English expects', () => {
    const cases: Array<[string, string]> = [
      ['2026-01-01', 'January 1st 2026'],
      ['2026-01-02', 'January 2nd 2026'],
      ['2026-01-03', 'January 3rd 2026'],
      ['2026-01-11', 'January 11th 2026'],
      ['2026-01-12', 'January 12th 2026'],
      ['2026-01-13', 'January 13th 2026'],
      ['2026-01-21', 'January 21st 2026'],
      ['2026-01-22', 'January 22nd 2026'],
      ['2026-01-23', 'January 23rd 2026'],
      ['2026-01-31', 'January 31st 2026'],
    ];
    for (const [iso, readable] of cases) {
      expect(formatPeriodDate(iso), iso).toBe(readable);
    }
  });

  it('joins two dates into one readable range', () => {
    expect(formatPeriodRange('2026-08-24', '2026-12-11')).toBe(
      'August 24th 2026 to December 11th 2026',
    );
  });
});
