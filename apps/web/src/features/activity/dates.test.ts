// This suite runs in UTC-03:00 (America/Sao_Paulo, no DST since 2019) no matter the machine.
// The vitest config cannot be edited, so the zone is set here before any `Date` is created.
declare const process: { env: Record<string, string | undefined> };
process.env.TZ = 'America/Sao_Paulo';

import { describe, expect, it } from 'vitest';

// Imported dynamically after the assignment: `Intl.DateTimeFormat` captures the default zone when
// created, and a static import would evaluate `./dates` before `process.env.TZ` is set.
const { formatDayHeading, formatImportedTime, formatRelativeTime, groupByLocalDay, localDayKey } =
  await import('./dates');

describe('dates time zone sanity', () => {
  it('runs in America/Sao_Paulo (UTC-03:00, no DST)', () => {
    expect(new Date('2026-07-01T12:00:00Z').getTimezoneOffset()).toBe(180);
  });
});

describe('localDayKey', () => {
  it('uses the local calendar day, not the UTC date, near midnight', () => {
    // 23:30 on Dec 18 local (already Dec 19 in UTC).
    expect(localDayKey('2026-12-19T02:30:00Z')).toBe('2026-12-18');
    // 00:00 on Dec 19 local.
    expect(localDayKey('2026-12-19T03:00:00Z')).toBe('2026-12-19');
  });

  it('rolls over the year on the local calendar', () => {
    // 23:59 on Dec 31, 2026 local (already Jan 1 in UTC).
    expect(localDayKey('2027-01-01T02:59:00Z')).toBe('2026-12-31');
    expect(localDayKey('2027-01-01T03:00:00Z')).toBe('2027-01-01');
  });

  it('zero-pads month and day', () => {
    expect(localDayKey('2026-01-05T15:00:00Z')).toBe('2026-01-05');
  });
});

describe('formatDayHeading', () => {
  const now = new Date('2026-12-18T15:00:00Z'); // 12:00 on Dec 18, 2026 local

  it('returns Hoje for the same local day', () => {
    expect(formatDayHeading('2026-12-18T03:00:00Z', now)).toBe('Hoje'); // 00:00 local
    expect(formatDayHeading('2026-12-18T15:00:00Z', now)).toBe('Hoje'); // same instant
    // 23:59:59 on Dec 18 local is still Hoje, although it is Dec 19 in UTC.
    expect(formatDayHeading('2026-12-19T02:59:59Z', now)).toBe('Hoje');
  });

  it('returns Ontem for the previous local calendar day, down to midnight', () => {
    expect(formatDayHeading('2026-12-17T03:00:00Z', now)).toBe('Ontem'); // 00:00 Dec 17 local
    // 23:59:59 on Dec 16 local is two calendar days before: a date, not Ontem.
    expect(formatDayHeading('2026-12-17T02:59:59Z', now)).toBe('16 de dezembro');
  });

  it('formats an older day of the same year with the full month and no year', () => {
    const laterInDecember = new Date('2026-12-25T15:00:00Z');
    expect(formatDayHeading('2026-12-18T15:00:00Z', laterInDecember)).toBe('18 de dezembro');
  });

  it('formats a day of another year with the year', () => {
    expect(formatDayHeading('2025-12-18T15:00:00Z', now)).toBe('18 de dezembro de 2025');
  });

  it('returns Ontem for Dec 31 when now is Jan 1 of the next year', () => {
    const newYear = new Date('2027-01-01T15:00:00Z'); // 12:00 on Jan 1, 2027 local
    expect(formatDayHeading('2026-12-31T15:00:00Z', newYear)).toBe('Ontem');
  });

  it('stays on the local day one second before midnight', () => {
    const newYear = new Date('2027-01-01T03:00:00Z'); // 00:00 on Jan 1, 2027 local
    // 23:59:59 on Dec 31 local, still Ontem.
    expect(formatDayHeading('2027-01-01T02:59:59Z', newYear)).toBe('Ontem');
  });
});

describe('formatRelativeTime', () => {
  const now = new Date('2026-12-18T15:00:00Z'); // 12:00 on Dec 18, 2026 local

  it('returns Agora below one minute, including future timestamps', () => {
    expect(formatRelativeTime('2026-12-18T14:59:01Z', now)).toBe('Agora'); // 59 s
    expect(formatRelativeTime('2026-12-18T15:00:00Z', now)).toBe('Agora'); // same instant
    expect(formatRelativeTime('2026-12-18T15:00:01Z', now)).toBe('Agora'); // 1 s in the future
    expect(formatRelativeTime('2026-12-19T15:00:00Z', now)).toBe('Agora'); // 1 day in the future
  });

  it('counts minutes below one hour, floored', () => {
    expect(formatRelativeTime('2026-12-18T14:59:00Z', now)).toBe('Há 1 min'); // exactly 1 min
    expect(formatRelativeTime('2026-12-18T14:00:01Z', now)).toBe('Há 59 min'); // 59 min 59 s
    expect(formatRelativeTime('2026-12-18T14:01:00Z', now)).toBe('Há 59 min'); // exactly 59 min
  });

  it('counts hours from one hour up on the same local day, floored', () => {
    expect(formatRelativeTime('2026-12-18T14:00:00Z', now)).toBe('Há 1 hora'); // exactly 60 min
    expect(formatRelativeTime('2026-12-18T12:30:00Z', now)).toBe('Há 2 horas'); // 2 h 30 min
  });

  it('shows 23 hours for a read at the start of the same local day', () => {
    const lateEvening = new Date('2026-12-19T02:59:00Z'); // 23:59 on Dec 18 local
    expect(formatRelativeTime('2026-12-18T03:00:00Z', lateEvening)).toBe('Há 23 horas'); // 23 h 59 min
  });

  it('uses local HH:mm for the previous local day, even minutes after midnight', () => {
    const justAfterMidnight = new Date('2026-12-19T03:02:00Z'); // 00:02 on Dec 19 local
    expect(formatRelativeTime('2026-12-19T02:57:00Z', justAfterMidnight)).toBe('23:57');

    const midnight = new Date('2026-12-19T03:00:00Z'); // 00:00 on Dec 19 local
    expect(formatRelativeTime('2026-12-19T02:59:30Z', midnight)).toBe('23:59');
  });

  it('uses local HH:mm for the previous day even when more than 24 h passed', () => {
    const nextNoon = new Date('2026-12-19T15:00:00Z'); // 12:00 on Dec 19 local
    // 00:00 on Dec 18 local: 36 h elapsed, but only one calendar day back.
    expect(formatRelativeTime('2026-12-18T03:00:00Z', nextNoon)).toBe('00:00');
  });

  it('uses local HH:mm for older days, including single-digit hours', () => {
    expect(formatRelativeTime('2026-12-16T15:00:00Z', now)).toBe('12:00');
    expect(formatRelativeTime('2026-12-12T14:05:00Z', now)).toBe('11:05');

    const earlyMorning = new Date('2026-12-18T04:00:00Z'); // 01:00 on Dec 18 local
    // 23:00 on Dec 12 local: 26 h elapsed, but a different local day.
    expect(formatRelativeTime('2026-12-13T02:00:00Z', earlyMorning)).toBe('23:00');
  });

  it('uses local HH:mm across the year boundary', () => {
    const newYear = new Date('2027-01-01T15:00:00Z'); // 12:00 on Jan 1, 2027 local
    expect(formatRelativeTime('2026-12-18T15:00:00Z', newYear)).toBe('12:00');
  });

  it('uses local HH:mm for a read just before New Year after midnight', () => {
    const justAfterNewYear = new Date('2027-01-01T03:05:00Z'); // 00:05 on Jan 1, 2027 local
    expect(formatRelativeTime('2027-01-01T02:55:00Z', justAfterNewYear)).toBe('23:55'); // 23:55 Dec 31
  });

  it('uses local HH:mm for a read two days before New Year', () => {
    const newYear = new Date('2027-01-01T15:00:00Z'); // 12:00 on Jan 1, 2027 local
    expect(formatRelativeTime('2026-12-30T15:00:00Z', newYear)).toBe('12:00');
  });
});

describe('formatImportedTime', () => {
  const now = new Date('2026-12-18T15:00:00Z'); // 12:00 on Dec 18, 2026 local

  it('prefixes Importado on relative times of the same local day', () => {
    expect(formatImportedTime('2026-12-18T14:59:01Z', now)).toBe('Importado agora');
    expect(formatImportedTime('2026-12-18T14:30:00Z', now)).toBe('Importado há 30 min');
    expect(formatImportedTime('2026-12-18T13:00:00Z', now)).toBe('Importado há 2 horas');
  });

  it('uses local HH:mm on other days, without the Importado prefix', () => {
    const justAfterMidnight = new Date('2026-12-19T03:02:00Z'); // 00:02 on Dec 19 local
    expect(formatImportedTime('2026-12-19T02:57:00Z', justAfterMidnight)).toBe('23:57');
    expect(formatImportedTime('2026-12-16T15:00:00Z', now)).toBe('12:00');
    expect(formatImportedTime('2025-12-18T15:00:00Z', now)).toBe('12:00');
  });
});

describe('groupByLocalDay', () => {
  interface Read {
    id: string;
    readAt: string;
  }

  it('groups by local day, keeping input order and the first appearance of each day', () => {
    const reads: Read[] = [
      { id: 'a', readAt: '2026-12-19T02:30:00Z' }, // 23:30 on Dec 18 local
      { id: 'b', readAt: '2026-12-19T12:00:00Z' }, // 09:00 on Dec 19 local
      { id: 'c', readAt: '2026-12-18T23:00:00Z' }, // 20:00 on Dec 18 local
      { id: 'd', readAt: '2026-12-19T15:00:00Z' }, // 12:00 on Dec 19 local
      { id: 'e', readAt: '2026-12-20T02:59:00Z' }, // 23:59 on Dec 19 local
      { id: 'f', readAt: '2026-12-20T03:00:00Z' }, // 00:00 on Dec 20 local
    ];

    const groups = groupByLocalDay(reads, (read) => read.readAt);

    expect(groups.map((group) => group.dayKey)).toEqual(['2026-12-18', '2026-12-19', '2026-12-20']);
    expect(groups.map((group) => group.items.map((read) => read.id))).toEqual([
      ['a', 'c'],
      ['b', 'd', 'e'],
      ['f'],
    ]);
  });

  it('returns no groups for an empty list', () => {
    expect(groupByLocalDay([], () => '2026-12-18T15:00:00Z')).toEqual([]);
  });
});
