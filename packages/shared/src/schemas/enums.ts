import { z } from 'zod';

export const workKindSchema = z.enum(['manga', 'comic', 'book', 'document']);

// `.cbr` is converted to `.cbz` at import, so it never reaches `FileFormat`.
export const fileFormatSchema = z.enum(['cbz', 'epub', 'pdf']);

export const originalFormatSchema = z.enum(['cbz', 'epub', 'pdf', 'cbr']);

export const themeNameSchema = z.enum(['matte', 'oled', 'light']);

export const readingDirectionSchema = z.enum(['rtl', 'ltr']);

export const progressBarPositionSchema = z.enum(['left', 'top', 'right', 'bottom', 'hidden']);

export type WorkKind = z.infer<typeof workKindSchema>;
export type FileFormat = z.infer<typeof fileFormatSchema>;
export type OriginalFormat = z.infer<typeof originalFormatSchema>;
export type ThemeName = z.infer<typeof themeNameSchema>;
export type ReadingDirection = z.infer<typeof readingDirectionSchema>;
export type ProgressBarPosition = z.infer<typeof progressBarPositionSchema>;
