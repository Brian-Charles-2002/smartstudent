const DEFAULT_SCHOOL_TIMEZONE = 'Africa/Harare';

const WEEKDAY_MAP: Record<string, number> = {
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
  Sun: 7,
};

/**
 * Returns the configured school IANA timezone (defaults to Zimbabwe CAT: `Africa/Harare`).
 */
export function getSchoolTimeZone(): string {
  const configured = process.env.SCHOOL_TIMEZONE?.trim();
  if (!configured) {
    return DEFAULT_SCHOOL_TIMEZONE;
  }
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: configured }).format(new Date());
    return configured;
  } catch {
    return DEFAULT_SCHOOL_TIMEZONE;
  }
}

/**
 * Formats `now` as `YYYY-MM-DD` in the school's local timezone.
 */
export function getSchoolDateString(
  now: Date = new Date(),
  timeZone: string = getSchoolTimeZone()
): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);

  const year = parts.find((p) => p.type === 'year')?.value ?? '1970';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${year}-${month}-${day}`;
}

/**
 * Returns ISO weekday (1 = Monday .. 7 = Sunday) in the school's local timezone.
 */
export function getSchoolDayOfWeek(
  now: Date = new Date(),
  timeZone: string = getSchoolTimeZone()
): number {
  const weekday = new Intl.DateTimeFormat('en-US', {
    timeZone,
    weekday: 'short',
  }).format(now);
  return WEEKDAY_MAP[weekday] ?? 1;
}

/**
 * Returns 24-hour `HH:MM` clock string in the school's local timezone.
 */
export function getSchoolCurrentHm(
  now: Date = new Date(),
  timeZone: string = getSchoolTimeZone()
): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);

  const hour = parts.find((p) => p.type === 'hour')?.value ?? '00';
  const minute = parts.find((p) => p.type === 'minute')?.value ?? '00';
  return `${hour.padStart(2, '0')}:${minute.padStart(2, '0')}`;
}
