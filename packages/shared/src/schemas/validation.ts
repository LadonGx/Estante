import { z } from 'zod';

// RFC 9562 UUID version 7 (time-ordered): version nibble 7, variant 10xx.
// Same rule as `baseRecordSchema` (01); kept here because that module does not
// export its helpers and record schemas need the rule for foreign keys too.
const UUID_V7_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const ISO_8601_DATETIME_REGEX =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(Z|[+-](\d{2}):(\d{2}))$/;

const SHA256_HEX_REGEX = /^[0-9a-f]{64}$/;

function isValidIsoDateTime(value: string): boolean {
  const match = ISO_8601_DATETIME_REGEX.exec(value);
  if (!match) {
    return false;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);

  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) {
    return false;
  }

  if (match[7] !== 'Z') {
    const offsetHour = Number(match[8]);
    const offsetMinute = Number(match[9]);
    if (offsetHour > 23 || offsetMinute > 59) {
      return false;
    }
  }

  const calendarCheck = new Date(0);
  calendarCheck.setUTCFullYear(year, month - 1, day);
  if (
    calendarCheck.getUTCFullYear() !== year ||
    calendarCheck.getUTCMonth() !== month - 1 ||
    calendarCheck.getUTCDate() !== day
  ) {
    return false;
  }

  return Number.isFinite(Date.parse(value));
}

export function uuidV7String(): z.ZodString {
  return z.string().regex(UUID_V7_REGEX, 'Invalid UUID v7');
}

export function isoDateTimeString(): z.ZodString {
  return z
    .string()
    .regex(ISO_8601_DATETIME_REGEX, 'Invalid ISO 8601 date-time')
    .refine(isValidIsoDateTime, 'Invalid calendar date-time');
}

export function sha256HexString(): z.ZodString {
  return z.string().regex(SHA256_HEX_REGEX, 'Invalid SHA-256 lowercase hex');
}

/** Non-empty after trim, kept untrimmed so stored data is never rewritten. */
export function nonEmptyString(): z.ZodString {
  return z.string().refine((value) => value.trim().length > 0, 'Must not be empty');
}
