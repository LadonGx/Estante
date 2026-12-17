import { workCategorySchema, type WorkCategory } from '@estante/shared';
import { db } from '../db';
import { nowIso } from '../clock';
import {
  applyPatch,
  applySoftDelete,
  buildRecord,
  createRepo,
  isActive,
  type ReadOptions,
} from './base-repo';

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

  /**
   * Makes the work belong to exactly `categoryIds`, in one transaction. Existing links (including
   * soft-deleted ones) are revived instead of re-added, because `&[workId+categoryId]` is unique.
   * Active links that are not wanted are soft-deleted.
   */
  async setCategoriesForWork(workId: string, categoryIds: string[]): Promise<void> {
    await db.transaction('rw', db.workCategories, async () => {
      const now = nowIso();
      const wanted = new Set(categoryIds);
      const existing = await db.workCategories.where('workId').equals(workId).toArray();
      const byCategory = new Map(existing.map((link) => [link.categoryId, link]));

      for (const categoryId of wanted) {
        const link = byCategory.get(categoryId);
        if (!link) {
          const record = buildRecord(workCategorySchema, { workId, categoryId }, now);
          await db.workCategories.add(record);
        } else if (!isActive(link)) {
          const revived = applyPatch(workCategorySchema, { ...link, deletedAt: null }, {}, now);
          await db.workCategories.put(revived);
        }
      }

      for (const link of existing) {
        if (isActive(link) && !wanted.has(link.categoryId)) {
          await db.workCategories.put(applySoftDelete(workCategorySchema, link, now));
        }
      }
    });
  },
};
