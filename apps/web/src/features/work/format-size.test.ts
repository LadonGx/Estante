import { describe, expect, it } from 'vitest';
import { formatSize } from './format-size';

const KB = 1024;
const MB = 1024 * KB;
const GB = 1024 * MB;

describe('formatSize', () => {
  it('formats bytes below 1 KB as whole bytes', () => {
    expect(formatSize(0)).toBe('0 B');
    expect(formatSize(512)).toBe('512 B');
    expect(formatSize(1023)).toBe('1023 B');
  });

  it('formats whole kilobytes without decimals', () => {
    expect(formatSize(812 * KB)).toBe('812 KB');
    expect(formatSize(1 * KB)).toBe('1 KB');
  });

  it('formats megabytes and gigabytes with a comma decimal and at most one decimal place', () => {
    expect(formatSize(12.4 * MB)).toBe('12,4 MB');
    expect(formatSize(1.2 * GB)).toBe('1,2 GB');
    expect(formatSize(148.6 * MB)).toBe('148,6 MB');
  });

  it('drops a trailing ,0 on whole values in larger units', () => {
    expect(formatSize(12 * MB)).toBe('12 MB');
    expect(formatSize(1 * GB)).toBe('1 GB');
  });

  it('promotes to the next unit at the 1024 boundary', () => {
    expect(formatSize(1024 * KB)).toBe('1 MB');
    expect(formatSize(1024 * MB)).toBe('1 GB');
  });
});
