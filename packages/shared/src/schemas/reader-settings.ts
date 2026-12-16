import { z } from 'zod';
import { baseRecordSchema } from './base-record';
import { readingDirectionSchema } from './enums';
import { uuidV7String } from './validation';

export const readerSettingsSchema = baseRecordSchema.extend({
  workId: uuidV7String(),
  visual: z.object({
    mode: z.enum(['single', 'longStrip']),
    // null = follow Work.kind (manga → rtl, others → ltr).
    direction: readingDirectionSchema.nullable(),
    background: z.enum(['default', 'oled', 'white']),
    fit: z.enum(['screen', 'width']),
  }),
  text: z.object({
    theme: z.enum(['paper', 'sepia', 'dark', 'oled']),
    font: z.enum(['serif', 'sans']),
    fontSize: z.number().int().min(50).max(300),
    columnWidthCh: z.number().int().min(50).max(72),
  }),
});

export type ReaderSettings = z.infer<typeof readerSettingsSchema>;
