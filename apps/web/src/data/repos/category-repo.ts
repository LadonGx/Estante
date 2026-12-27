import { categorySchema, toSortTitle, workCategorySchema, type Category } from '@estante/shared';
import { RESERVED_TAB_NAMES } from '../../constants/labels';
import { db } from '../db';
import { nowIso } from '../clock';
import {
  applyPatch,
  applySoftDelete,
  buildRecord,
  createRepo,
  isActive,
  type NewRecord,
  type RecordPatch,
} from './base-repo';

export type CategoryNameReason = 'empty' | 'too-long' | 'duplicate' | 'reserved';

/** Thrown by `categoryRepo.create` / `rename` when the name breaks the category rules. */
export class CategoryNameError extends Error {
  readonly reason: CategoryNameReason;

  constructor(reason: CategoryNameReason) {
    super(`Invalid category name: ${reason}`);
    this.name = 'CategoryNameError';
    this.reason = reason;
  }
}

const MAX_CATEGORY_NAME_LENGTH = 40;
const RESERVED_NORMALIZED = new Set(RESERVED_TAB_NAMES.map(toSortTitle));

/**
 * Shared by the UI and the repository so they cannot drift. Returns the rejection reason or `null`
 * when the name is valid: trimmed 1–40 characters, not a fixed tab name, and unique among active
 * categories case- and accent-insensitively (`toSortTitle`). Keeping the stored name of the same
 * category (`ignoreId`, after trimming both) is accepted before any other check, so an existing
 * category that now breaks a rule (reserved, too long, duplicate) can still be saved unchanged.
 */
export function validateCategoryName(
  name: string,
  existing: Category[],
  ignoreId?: string,
): CategoryNameReason | null {
  const trimmed = name.trim();
  if (ignoreId !== undefined) {
    const stored = existing.find((category) => category.id === ignoreId && isActive(category));
    if (stored !== undefined && stored.name.trim() === trimmed) return null;
  }
  if (trimmed.length === 0) return 'empty';
  if (trimmed.length > MAX_CATEGORY_NAME_LENGTH) return 'too-long';

  const normalized = toSortTitle(trimmed);
  if (RESERVED_NORMALIZED.has(normalized)) return 'reserved';

  const duplicate = existing.some(
    (category) =>
      isActive(category) && category.id !== ignoreId && toSortTitle(category.name) === normalized,
  );
  return duplicate ? 'duplicate' : null;
}

function requireValidName(name: string, existing: Category[], ignoreId?: string): string {
  const reason = validateCategoryName(name, existing, ignoreId);
  if (reason) throw new CategoryNameError(reason);
  return name.trim();
}

const base = createRepo(db.categories, categorySchema);

/** New contract (`create(name)`) plus the legacy record-input form kept for existing callers. */
async function createCategory(name: string): Promise<Category>;
async function createCategory(
  input: NewRecord<Category>,
  options?: { id?: string },
): Promise<Category>;
async function createCategory(
  nameOrInput: string | NewRecord<Category>,
  options?: { id?: string },
): Promise<Category> {
  return db.transaction('rw', db.categories, async () => {
    const active = await db.categories.filter(isActive).toArray();
    if (typeof nameOrInput === 'string') {
      const name = requireValidName(nameOrInput, active);
      const maxSortIndex = active.reduce((max, category) => Math.max(max, category.sortIndex), -1);
      const record = buildRecord(categorySchema, {
        name,
        sortIndex: maxSortIndex + 1,
      });
      await db.categories.add(record);
      return record;
    }

    const name = requireValidName(nameOrInput.name, active);
    const record = buildRecord(categorySchema, { ...nameOrInput, name }, undefined, options?.id);
    await db.categories.add(record);
    return record;
  });
}

async function updateCategory(id: string, patch: RecordPatch<Category>): Promise<Category> {
  const requestedName = patch.name;
  if (requestedName === undefined) {
    return base.update(id, patch);
  }

  return db.transaction('rw', db.categories, async () => {
    const existing = await db.categories.get(id);
    if (!existing || !isActive(existing)) {
      throw new Error(`Record not found: ${id}`);
    }
    const active = await db.categories.filter(isActive).toArray();
    const name = requireValidName(requestedName, active, id);
    const updated = applyPatch(categorySchema, existing, { ...patch, name }, nowIso());
    await db.categories.put(updated);
    return updated;
  });
}

async function softDeleteCategory(id: string): Promise<void> {
  await db.transaction('rw', [db.categories, db.workCategories], async () => {
    const existing = await db.categories.get(id);
    if (!existing || !isActive(existing)) return;

    const now = nowIso();
    await db.categories.put(applySoftDelete(categorySchema, existing, now));

    const links = await db.workCategories.where('categoryId').equals(id).filter(isActive).toArray();
    for (const link of links) {
      await db.workCategories.put(applySoftDelete(workCategorySchema, link, now));
    }
  });
}

export const categoryRepo = {
  ...base,
  create: createCategory,
  update: updateCategory,
  softDelete: softDeleteCategory,

  /** Active categories ordered by `sortIndex` asc. */
  async listOrdered(): Promise<Category[]> {
    const categories = await db.categories.filter(isActive).toArray();
    return categories.sort((a, b) => a.sortIndex - b.sortIndex);
  },

  async rename(id: string, name: string): Promise<Category> {
    return db.transaction('rw', db.categories, async () => {
      const existing = await db.categories.get(id);
      if (!existing || !isActive(existing)) {
        throw new Error(`Record not found: ${id}`);
      }
      const active = await db.categories.filter(isActive).toArray();
      const trimmed = requireValidName(name, active, id);
      const updated = applyPatch(categorySchema, existing, { name: trimmed }, nowIso());
      await db.categories.put(updated);
      return updated;
    });
  },

  /** Rewrites `sortIndex` to each id's position, in one transaction. Unknown ids are skipped. */
  async reorder(categoryIds: string[]): Promise<void> {
    await db.transaction('rw', db.categories, async () => {
      const now = nowIso();
      for (const [position, id] of categoryIds.entries()) {
        const existing = await db.categories.get(id);
        if (!existing || !isActive(existing)) continue;
        await db.categories.put(applyPatch(categorySchema, existing, { sortIndex: position }, now));
      }
    });
  },
};
