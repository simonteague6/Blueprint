/** Hundredths in storage, human credits in the field. */
export function formatCredits(hundredths: number): string {
  const whole = Math.trunc(hundredths / 100);
  const fraction = hundredths % 100;
  if (fraction === 0) return String(whole);
  return `${whole}.${String(fraction).padStart(2, '0').replace(/0$/, '')}`;
}

/** Null for a blank field, undefined for an invalid one, hundredths for a valid one. */
export function parseCredits(text: string): number | null | undefined {
  const trimmed = text.trim();
  if (trimmed === '') return null;
  const match = /^(\d{1,2})(?:\.(\d{1,2}))?$/.exec(trimmed);
  if (match === null) return undefined;
  const cents = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
  if (cents > 9900) return undefined;
  return cents;
}
