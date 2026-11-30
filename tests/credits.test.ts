import { describe, expect, it } from 'vite-plus/test';
import { formatCredits, parseCredits } from '../src/ui/commitments/credits.js';

describe('credits', () => {
  it('formats stored hundredths as human credits without trailing zeroes', () => {
    expect(formatCredits(0)).toBe('0');
    expect(formatCredits(300)).toBe('3');
    expect(formatCredits(350)).toBe('3.5');
    expect(formatCredits(305)).toBe('3.05');
    expect(formatCredits(9900)).toBe('99');
  });

  it('parses human credits into hundredths', () => {
    expect(parseCredits('')).toBeNull();
    expect(parseCredits('   ')).toBeNull();
    expect(parseCredits('3')).toBe(300);
    expect(parseCredits('3.5')).toBe(350);
    expect(parseCredits('3.05')).toBe(305);
    expect(parseCredits('99')).toBe(9900);
    expect(parseCredits('99.00')).toBe(9900);
  });

  it('refuses anything the write would reject', () => {
    expect(parseCredits('99.01')).toBeUndefined();
    expect(parseCredits('100')).toBeUndefined();
    expect(parseCredits('3.456')).toBeUndefined();
    expect(parseCredits('-1')).toBeUndefined();
    expect(parseCredits('abc')).toBeUndefined();
  });
});
