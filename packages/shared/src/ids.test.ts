import { setTimeout as delay } from 'node:timers/promises';
import { describe, expect, it } from 'vitest';
import { newId } from './ids';

const UUID_V7_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

describe('newId', () => {
  it('returns a valid RFC 9562 UUID v7 string', () => {
    const id = newId();
    expect(id).toMatch(UUID_V7_REGEX);
  });

  it('generates 1,000 unique ids already in ascending lexicographic order', () => {
    const count = 1000;
    const ids: string[] = [];

    for (let i = 0; i < count; i += 1) {
      ids.push(newId());
    }

    expect(new Set(ids).size).toBe(count);

    for (let i = 1; i < ids.length; i += 1) {
      const prev = ids[i - 1];
      const curr = ids[i];
      expect(prev).toBeDefined();
      expect(curr).toBeDefined();
      expect((prev ?? '') < (curr ?? '')).toBe(true);
    }

    expect(ids).toEqual([...ids].sort());
  });

  it('sorts an id generated after a >=2 ms wait after earlier ones', async () => {
    const earlier = newId();
    await delay(5);
    const later = newId();

    expect(earlier < later).toBe(true);
  });
});
