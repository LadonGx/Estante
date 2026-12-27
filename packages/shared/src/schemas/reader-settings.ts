import { z } from 'zod';
import { baseRecordSchema } from './base-record';
import { progressBarPositionSchema, readingDirectionSchema } from './enums';
import { uuidV7String } from './validation';

export const readerSettingsSchema = baseRecordSchema.extend({
  workId: uuidV7String(),
  visual: z.object({
    mode: z.enum(['single', 'longStrip', 'double']),
    // null = follow Work.kind (manga → rtl, others → ltr).
    direction: readingDirectionSchema.nullable(),
    background: z.enum(['default', 'oled', 'white']),
    fit: z.enum(['screen', 'width', 'original']),
    doubleOffset: z.boolean(),
    stretchSmall: z.boolean(),
    cropBorders: z.boolean(),
    brightness: z.number().int().min(30).max(100),
    warmFilter: z.boolean(),
    grayscale: z.boolean(),
    // % of the stage; null = automatic width.
    stripWidth: z.number().int().min(10).max(100).nullable(),
    stripGap: z.number().int().min(0).max(48),
    autoTurnSeconds: z.number().int().min(3).max(60),
    autoScrollMode: z.enum(['continuous', 'step']),
    autoScrollSpeed: z.number().int().min(20).max(500),
    scrollStep: z.number().int().min(25).max(100),
    scrollStyle: z.enum(['smooth', 'instant']),
    swipeToTurn: z.boolean(),
    // null = follow AppSettings.progressBar.
    progressBar: progressBarPositionSchema.nullable(),
  }),
  text: z.object({
    theme: z.enum(['paper', 'sepia', 'dark', 'oled']),
    font: z.enum(['serif', 'sans']),
    fontSize: z.number().int().min(50).max(300),
    columnWidthCh: z.number().int().min(50).max(72),
    progressBar: progressBarPositionSchema.nullable(),
  }),
});

export type ReaderSettings = z.infer<typeof readerSettingsSchema>;
