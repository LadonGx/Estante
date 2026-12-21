// This suite runs in UTC-03:00 (America/Sao_Paulo, no DST since 2019) no matter the machine.
// The vitest config cannot be edited, so the zone is set here before any `Date` is created.
declare const process: { env: Record<string, string | undefined> };
process.env.TZ = 'America/Sao_Paulo';

import { describe, expect, it } from 'vitest';

// Imported dynamically after the assignment: `Intl.DateTimeFormat` captures the default zone when
// created, and a static import would evaluate `./dates` before `process.env.TZ` is set.
const { formatDayHeading, formatRelativeTime, groupByLocalDay, localDayKey } =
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
    expect(formatDayHeading('2026-12-17T02:59:59Z', now)).toBe('16 de dez.');
  });

  it('formats an older day of the same year without the year', () => {
    const laterInDecember = new Date('2026-12-25T15:00:00Z');
    expect(formatDayHeading('2026-12-18T15:00:00Z', laterInDecember)).toBe('18 de dez.');
  });

  it('formats a day of another year with the year', () => {
    expect(formatDayHeading('2025-12-18T15:00:00Z', now)).toBe('18 de dez. de 2025');
  });

  it('returns Ontem for Dec 31 when now is Jan 1 of the next year', () => {
    const newYear = new Date('2027-01-01T15:00:00Z'); // 12:00 on Jan 1, 2027 local
    expect(formatDayHeading('2026-12-31T15:00:00Z', newYear)).toBe('Ontem');
  });
});

describe('formatRelativeTime', () => {
  const now = new Date('2026-12-18T15:00:00Z'); // 12:00 on Dec 18, 2026 local

  it('returns agora below one minute, including future timestamps', () => {
    expect(formatRelativeTime('2026-12-18T14:59:01Z', now)).toBe('agora'); // 59 s
    expect(formatRelativeTime('2026-12-18T15:00:00Z', now)).toBe('agora'); // same instant
    expect(formatRelativeTime('2026-12-18T15:00:01Z', now)).toBe('agora'); // 1 s in the future
    expect(formatRelativeTime('2026-12-19T15:00:00Z', now)).toBe('agora'); // 1 day in the future
  });

  it('counts minutes below one hour, floored', () => {
    expect(formatRelativeTime('2026-12-18T14:59:00Z', now)).toBe('há 1 min'); // exactly 1 min
    expect(formatRelativeTime('2026-12-18T14:00:01Z', now)).toBe('há 59 min'); // 59 min 59 s
    expect(formatRelativeTime('2026-12-18T14:01:00Z', now)).toBe('há 59 min'); // exactly 59 min
  });

  it('counts hours from one hour up on the same local day, floored', () => {
    expect(formatRelativeTime('2026-12-18T14:00:00Z', now)).toBe('há 1 h'); // exactly 60 min
    expect(formatRelativeTime('2026-12-18T12:30:00Z', now)).toBe('há 2 h'); // 2 h 30 min
  });

  it('shows 23 h for a read at the start of the same local day', () => {
    const lateEvening = new Date('2026-12-19T02:59:00Z'); // 23:59 on Dec 18 local
    expect(formatRelativeTime('2026-12-18T03:00:00Z', lateEvening)).toBe('há 23 h'); // 23 h 59 min
  });

  it('returns ontem for the previous local day, even minutes or seconds after midnight', () => {
    const justAfterMidnight = new Date('2026-12-19T03:02:00Z'); // 00:02 on Dec 19 local
    expect(formatRelativeTime('2026-12-19T02:57:00Z', justAfterMidnight)).toBe('ontem'); // 5 min

    const midnight = new Date('2026-12-19T03:00:00Z'); // 00:00 on Dec 19 local
    expect(formatRelativeTime('2026-12-19T02:59:30Z', midnight)).toBe('ontem'); // 30 s
  });

  it('returns ontem for the previous day even when more than 24 h passed', () => {
    const nextNoon = new Date('2026-12-19T15:00:00Z'); // 12:00 on Dec 19 local
    // 00:00 on Dec 18 local: 36 h elapsed, but only one calendar day back.
    expect(formatRelativeTime('2026-12-18T03:00:00Z', nextNoon)).toBe('ontem');
  });

  it('counts calendar days from 2 up to 6, regardless of elapsed hours', () => {
    expect(formatRelativeTime('2026-12-16T15:00:00Z', now)).toBe('há 2 dias');
    expect(formatRelativeTime('2026-12-12T15:00:00Z', now)).toBe('há 6 dias');

    const earlyMorning = new Date('2026-12-18T04:00:00Z'); // 01:00 on Dec 18 local
    // 23:00 on Dec 12 local: 26 h elapsed, but 6 calendar days.
    expect(formatRelativeTime('2026-12-13T02:00:00Z', earlyMorning)).toBe('há 6 dias');
  });

  it('switches to the short date from 7 calendar days on', () => {
    expect(formatRelativeTime('2026-12-11T15:00:00Z', now)).toBe('11 de dez.');

    const midnight = new Date('2026-12-18T03:00:00Z'); // 00:00 on Dec 18 local
    // 00:00 on Dec 11 local is 7 days before; one second earlier is 8 days.
    expect(formatRelativeTime('2026-12-11T03:00:00Z', midnight)).toBe('11 de dez.');
    expect(formatRelativeTime('2026-12-11T02:59:59Z', midnight)).toBe('10 de dez.');
  });

  it('includes the year in the short date only when it differs from now', () => {
    const newYear = new Date('2027-01-01T15:00:00Z'); // 12:00 on Jan 1, 2027 local
    expect(formatRelativeTime('2026-12-18T15:00:00Z', newYear)).toBe('18 de dez. de 2026');
  });

  it('returns ontem across the year boundary', () => {
    const justAfterNewYear = new Date('2027-01-01T03:05:00Z'); // 00:05 on Jan 1, 2027 local
    expect(formatRelativeTime('2027-01-01T02:55:00Z', justAfterNewYear)).toBe('ontem'); // 23:55 Dec 31
  });

  it('counts days across the year boundary', () => {
    const newYear = new Date('2027-01-01T15:00:00Z'); // 12:00 on Jan 1, 2027 local
    expect(formatRelativeTime('2026-12-30T15:00:00Z', newYear)).toBe('há 2 dias');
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
