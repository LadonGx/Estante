import { v7 as uuidv7 } from 'uuid';

/**
 * Generates a time-ordered, monotonic UUID v7 string.
 */
export function newId(): string {
  return uuidv7();
}
