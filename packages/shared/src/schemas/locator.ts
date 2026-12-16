import { z } from 'zod';
import { nonEmptyString } from './validation';

const cbzLocatorSchema = z
  .object({
    type: z.literal('cbz'),
    pageIndex: z.number().int().min(0),
    total: z.number().int().min(1),
  })
  .refine((locator) => locator.pageIndex < locator.total, {
    message: 'pageIndex must be lower than total',
    path: ['pageIndex'],
  });

const epubLocatorSchema = z.object({
  type: z.literal('epub'),
  cfi: nonEmptyString(),
  fraction: z.number().min(0).max(1),
});

const pdfLocatorSchema = z
  .object({
    type: z.literal('pdf'),
    pageNumber: z.number().int().min(1),
    total: z.number().int().min(1),
  })
  .refine((locator) => locator.pageNumber <= locator.total, {
    message: 'pageNumber must not exceed total',
    path: ['pageNumber'],
  });

export const locatorSchema = z.discriminatedUnion('type', [
  cbzLocatorSchema,
  epubLocatorSchema,
  pdfLocatorSchema,
]);

export type Locator = z.infer<typeof locatorSchema>;
