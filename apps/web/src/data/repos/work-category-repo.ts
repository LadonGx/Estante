import { workCategorySchema, type WorkCategory } from '@estante/shared';
import { db } from '../db';
import { createRepo, isActive, type ReadOptions } from './base-repo';

const base = createRepo(db.workCategories, workCategorySchema);

export const workCategoryRepo = {
  ...base,

  async listByWork(workId: string, options: ReadOptions = {}): Promise<WorkCategory[]> {
    const links = await db.workCategories.where('workId').equals(workId).toArray();
    return options.includeDeleted ? links : links.filter(isActive);
  },

  async listByCategory(categoryId: string, options: ReadOptions = {}): Promise<WorkCategory[]> {
    const links = await db.workCategories.where('categoryId').equals(categoryId).toArray();
    return options.includeDeleted ? links : links.filter(isActive);
  },
};
