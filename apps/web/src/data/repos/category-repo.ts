import { categorySchema } from '@estante/shared';
import { db } from '../db';
import { createRepo } from './base-repo';

export const categoryRepo = createRepo(db.categories, categorySchema);
