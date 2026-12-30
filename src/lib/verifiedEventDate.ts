/**
 * Convert an explicitly written year-month-day in an official schedule label
 * into the calendar's YYYY-MM-DD key. Partial or invalid dates are omitted.
 */
export function parseVerifiedEventCalendarDate(value: unknown): string | undefined {
  if (typeof value !== 'string' || !value.trim()) return undefined;

  const text = value.trim();
  const korean = text.match(/(?:^|[^0-9])(\\d{4})\\s*년\\s*(\\d{1,2})\\s*월\\s*(\\d{1,2})\\s*일/);
  const numeric = text.match(/(?:^|[^0-9])(\\d{4})[-./]\\s*(\\d{1,2})[-./]\\s*(\\d{1,2})(?!\\d)/);
  const match = korean ?? numeric;
  if (!match) return undefined;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return undefined;
  }

  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    return undefined;
  }

  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}
