import { ACTIVITY_LABELS } from '../../constants/labels';

const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

const dayFormatter = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'long' });
const yearDayFormatter = new Intl.DateTimeFormat('pt-BR', {
  day: 'numeric',
  month: 'long',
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

export function isSameLocalDay(a: Date, b: Date): boolean {
  return localDayNumber(a) === localDayNumber(b);
}

function formatLocalTime(date: Date): string {
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Local calendar day of an ISO timestamp as `YYYY-MM-DD`. */
export function localDayKey(iso: string): string {
  const date = new Date(iso);
  return `${pad(date.getFullYear(), 4)}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Day group heading: `Hoje`, `Ontem`, `18 de dezembro` or `18 de dezembro de 2025`. */
export function formatDayHeading(iso: string, now: Date): string {
  const date = new Date(iso);
  const dayDiff = localDayNumber(now) - localDayNumber(date);

  if (dayDiff === 0) return ACTIVITY_LABELS.today;
  if (dayDiff === 1) return ACTIVITY_LABELS.yesterday;
  return date.getFullYear() === now.getFullYear()
    ? dayFormatter.format(date)
    : yearDayFormatter.format(date);
}

/**
 * Relative time today (`Agora`, `Há X min`, `Há X horas`) and local `HH:mm` on another day.
 * Future timestamps (clock skew) read as `Agora`.
 */
export function formatRelativeTime(iso: string, now: Date): string {
  const date = new Date(iso);
  const elapsedMs = now.getTime() - date.getTime();

  if (elapsedMs < 0) return ACTIVITY_LABELS.now;
  if (!isSameLocalDay(date, now)) return formatLocalTime(date);

  const minutes = Math.floor(elapsedMs / MINUTE_MS);
  if (minutes < 1) return ACTIVITY_LABELS.now;
  if (minutes < 60) return ACTIVITY_LABELS.minutes(minutes);
  return ACTIVITY_LABELS.hours(Math.floor(elapsedMs / HOUR_MS));
}

/** Time shown on mobile in "Novos": `Importado há 2 horas` today, `14:20` on other days. */
export function formatImportedTime(iso: string, now: Date): string {
  const date = new Date(iso);
  if (isSameLocalDay(date, now)) {
    return ACTIVITY_LABELS.imported(formatRelativeTime(iso, now));
  }
  return formatRelativeTime(iso, now);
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
