import { ACTIVITY_LABELS } from '../../constants/labels';

const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

const shortDateFormatter = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'short' });
const yearDateFormatter = new Intl.DateTimeFormat('pt-BR', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

function pad(value: number, length = 2): string {
  return String(value).padStart(length, '0');
}

/**
 * Number of the local calendar day, built from UTC midnight of the local year/month/day so day
 * differences are exact even on DST transitions (never `iso.slice(0, 10)`, which is the UTC day).
 */
function localDayNumber(date: Date): number {
  return Math.round(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY_MS);
}

function formatShortDate(date: Date, now: Date): string {
  return date.getFullYear() === now.getFullYear()
    ? shortDateFormatter.format(date)
    : yearDateFormatter.format(date);
}

/** Local calendar day of an ISO timestamp as `YYYY-MM-DD`. */
export function localDayKey(iso: string): string {
  const date = new Date(iso);
  return `${pad(date.getFullYear(), 4)}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Day group heading: `Hoje`, `Ontem`, `18 de dez.` (same year) or `18 de dez. de 2025`. */
export function formatDayHeading(iso: string, now: Date): string {
  const date = new Date(iso);
  const dayDiff = localDayNumber(now) - localDayNumber(date);

  if (dayDiff === 0) return ACTIVITY_LABELS.today;
  if (dayDiff === 1) return ACTIVITY_LABELS.yesterday;
  return formatShortDate(date, now);
}

/**
 * Relative time of an ISO timestamp by local calendar day: `agora`, `há X min`, `há X h`, `ontem`,
 * `há X dias` or the short date. Future timestamps (clock skew) read as `agora`.
 */
export function formatRelativeTime(iso: string, now: Date): string {
  const date = new Date(iso);
  const elapsedMs = now.getTime() - date.getTime();

  if (elapsedMs < 0) return ACTIVITY_LABELS.justNow;

  const dayDiff = localDayNumber(now) - localDayNumber(date);

  if (dayDiff === 0) {
    const minutes = Math.floor(elapsedMs / MINUTE_MS);
    if (minutes < 1) return ACTIVITY_LABELS.justNow;
    if (minutes < 60) return ACTIVITY_LABELS.minutesAgo(minutes);
    return ACTIVITY_LABELS.hoursAgo(Math.floor(elapsedMs / HOUR_MS));
  }
  if (dayDiff === 1) return ACTIVITY_LABELS.yesterdayRelative;
  if (dayDiff < 7) return ACTIVITY_LABELS.daysAgo(dayDiff);
  return formatShortDate(date, now);
}

/** Groups items by the local calendar day of their timestamp, keeping input order in each group. */
export function groupByLocalDay<T>(
  items: T[],
  getIso: (item: T) => string,
): { dayKey: string; items: T[] }[] {
  const groups = new Map<string, T[]>();

  for (const item of items) {
    const dayKey = localDayKey(getIso(item));
    const group = groups.get(dayKey);
    if (group) {
      group.push(item);
    } else {
      groups.set(dayKey, [item]);
    }
  }

  return [...groups].map(([dayKey, groupItems]) => ({ dayKey, items: groupItems }));
}
