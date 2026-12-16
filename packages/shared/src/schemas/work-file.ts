import { z } from 'zod';
import { baseRecordSchema } from './base-record';
import { fileFormatSchema, originalFormatSchema } from './enums';
import { isoDateTimeString, nonEmptyString, sha256HexString, uuidV7String } from './validation';

export const workFileSchema = baseRecordSchema.extend({
  workId: uuidV7String(),
  fileName: nonEmptyString(),
  format: fileFormatSchema,
  originalFormat: originalFormatSchema,
  sizeBytes: z.number().int().min(0),
  sourceSha256: sha256HexString(),
  sha256: sha256HexString(),
  storageKey: nonEmptyString(),
  coverKey: z.string().nullable(),
  label: nonEmptyString(),
  title: z.string().nullable(),
  number: z.number().nullable(),
  volume: z.number().nullable(),
  sortIndex: z.number(),
  pageCount: z.number().int().min(0).nullable(),
  importedAt: isoDateTimeString(),
});

export type WorkFile = z.infer<typeof workFileSchema>;
