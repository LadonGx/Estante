import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_READER_SETTINGS } from '@estante/shared';
import type { ReaderSettingsValues } from '../../../data/repos';
import { createSliderWriter, splitSliderDraft, type SliderDraft } from './slider-writer';

type Visual = ReaderSettingsValues['visual'];

const visual = (patch: Partial<Visual> = {}): Visual => ({
  ...DEFAULT_READER_SETTINGS.visual,
  ...patch,
});

/** A writer with its writes and drafts recorded. A write ends when the test says so, if `slow`. */
function setup({ slow = false } = {}) {
  const writes: { at: number; patch: SliderDraft }[] = [];
  const drafts: (SliderDraft | null)[] = [];
  const pending: ((saved: boolean) => void)[] = [];
  let saved = true;
  const writer = createSliderWriter();
  writer.connect({
    save(patch) {
      writes.push({ at: Date.now(), patch });
      if (!slow) return Promise.resolve(saved);
      return new Promise((resolve) => pending.push(resolve));
    },
    onDraft: (patch) => drafts.push(patch),
  });
  writer.observe(visual());
  return {
    writer,
    drafts,
    writes,
    patches: () => writes.map((write) => write.patch),
    fail: () => {
      saved = false;
    },
    finish: async (ok = true) => {
      pending.shift()?.(ok);
      await vi.advanceTimersByTimeAsync(0);
    },
  };
}

const tick = (ms: number) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => {
  vi.useFakeTimers({ now: 10_000 });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('writes of the sliders', () => {
  it('writes the first value at once, then at most once every 200 ms', async () => {
    const { writer, writes } = setup();

    // A movement every 16 ms for two seconds.
    for (let step = 0; step < 125; step += 1) {
      writer.move('brightness', 30 + (step % 70));
      if (step === 0) expect(writes).toHaveLength(1);
      await tick(16);
    }
    await tick(200);

    const times = writes.map((write) => write.at);
    expect(times.slice(1).every((at, index) => at - times[index]! >= 200)).toBe(true);
    expect(times.filter((at) => at < 11_000).length).toBeLessThanOrEqual(5);
    expect(writes.length).toBeGreaterThanOrEqual(9);
    expect(writes.length).toBeLessThanOrEqual(11);
    expect(writes.at(-1)!.patch).toEqual({ brightness: 30 + (124 % 70) });
  });

  it('keeps the gap between two sliders together, and both last values', async () => {
    const { writer, writes, patches } = setup();

    writer.move('brightness', 50);
    writer.move('stripGap', 8);
    writer.move('brightness', 45);
    writer.move('stripGap', 12);
    await tick(1000);

    expect(patches()).toEqual([{ brightness: 50 }, { stripGap: 12 }, { brightness: 45 }]);
    expect(writes[1]!.at - writes[0]!.at).toBe(200);
    expect(writes[2]!.at - writes[1]!.at).toBe(200);
  });

  it('never starts a second write while the first is on the way: only the newest waits', async () => {
    const { writer, patches, finish } = setup({ slow: true });

    writer.move('brightness', 90);
    writer.move('brightness', 80);
    writer.move('brightness', 70);
    await tick(5000);
    expect(patches()).toEqual([{ brightness: 90 }]);

    await finish();
    expect(patches()).toEqual([{ brightness: 90 }, { brightness: 70 }]);
  });

  it('does not write a value twice in a row', async () => {
    const { writer, patches, finish } = setup({ slow: true });

    writer.move('brightness', 90);
    writer.move('brightness', 80);
    writer.move('brightness', 90);
    await finish();
    await tick(1000);
    writer.flushNow();

    expect(patches()).toEqual([{ brightness: 90 }]);
  });

  it('writes what waits at once, also in the middle of a write', () => {
    const { writer, patches } = setup({ slow: true });

    writer.move('brightness', 90);
    writer.move('brightness', 80);
    writer.move('stripGap', 4);
    writer.flushNow();
    writer.flushNow();

    expect(patches()).toEqual([{ brightness: 90 }, { brightness: 80 }, { stripGap: 4 }]);
  });
});

describe('the draft', () => {
  it('is given once per frame with the newest value', async () => {
    const { writer, drafts } = setup({ slow: true });

    writer.move('brightness', 90);
    writer.move('brightness', 80);
    writer.move('brightness', 70);
    expect(drafts).toEqual([]);
    await tick(20);

    expect(drafts).toEqual([{ brightness: 70 }]);
    // The slider itself has it at once.
    expect(writer.getDraft()).toEqual({ brightness: 70 });
  });

  it('stays after the write until the stored values have it', async () => {
    const { writer, drafts, finish } = setup({ slow: true });

    writer.move('brightness', 60);
    await tick(20);
    await finish();
    await tick(5000);
    // An update of the screens that is still the old one.
    writer.observe(visual());
    expect(writer.getDraft()).toEqual({ brightness: 60 });

    writer.observe(visual({ brightness: 60 }));
    expect(drafts).toEqual([{ brightness: 60 }, null]);
    expect(writer.getDraft()).toBeNull();
  });

  it('is not dropped by the update of an earlier value of the same drag', async () => {
    const { writer } = setup();

    writer.move('brightness', 90);
    await tick(300);
    writer.move('brightness', 60);
    await tick(300);
    writer.observe(visual({ brightness: 90 }));

    expect(writer.getDraft()).toEqual({ brightness: 60 });
  });

  it('gives way to a value chosen somewhere else', async () => {
    const { writer } = setup();

    writer.move('brightness', 60);
    await tick(300);
    writer.observe(visual({ brightness: 35 }));

    expect(writer.getDraft()).toBeNull();
  });

  it('goes away when the write fails', async () => {
    const { writer, drafts, fail } = setup();
    fail();

    writer.move('brightness', 60);
    await tick(300);

    expect(writer.getDraft()).toBeNull();
    expect(drafts.filter((draft) => draft !== null).length).toBeLessThanOrEqual(1);
    expect(drafts.at(-1) ?? null).toBeNull();
  });

  it('can write again the value that failed', async () => {
    const { writer, patches, finish } = setup({ slow: true });

    writer.move('brightness', 60);
    await finish(false);
    await tick(300);
    writer.move('brightness', 60);

    expect(patches()).toEqual([{ brightness: 60 }, { brightness: 60 }]);
  });

  it('ends with the writes once nothing observes anymore', async () => {
    const { writer, drafts, finish } = setup({ slow: true });

    writer.move('brightness', 60);
    await tick(20);
    writer.detach();
    expect(writer.getDraft()).toEqual({ brightness: 60 });
    await finish();

    expect(drafts.at(-1)).toBeNull();
  });
});

describe('after detach', () => {
  it('leaves no frame behind, never gives a draft, and still writes the last value', async () => {
    const { writer, drafts, patches, finish } = setup({ slow: true });
    // Both movements in the frame in which the screen is left.
    writer.move('brightness', 60);
    writer.move('brightness', 50);
    writer.detach();

    expect(vi.getTimerCount()).toBe(0);
    await tick(1000);
    await finish();
    await finish();

    expect(drafts).toEqual([]);
    expect(patches()).toEqual([{ brightness: 60 }, { brightness: 50 }]);
  });

  it('ends a draft that was given, once, and does not call again', async () => {
    const { writer, drafts, finish } = setup({ slow: true });
    writer.move('brightness', 60);
    await tick(20);
    // A newer value waits for its frame.
    writer.move('brightness', 50);
    writer.detach();
    expect(drafts).toEqual([{ brightness: 60 }, null]);

    await tick(1000);
    await finish();
    await finish();
    writer.flushNow();

    expect(drafts).toEqual([{ brightness: 60 }, null]);
  });

  it('works as before when attached again, as StrictMode does', async () => {
    const { writer, drafts, finish } = setup({ slow: true });
    writer.detach();
    writer.attach();

    writer.move('brightness', 60);
    await tick(20);
    await finish();
    writer.observe(visual({ brightness: 60 }));

    expect(drafts).toEqual([{ brightness: 60 }, null]);
  });

  it('gives a draft still on the way again when attached again', async () => {
    const { writer, drafts, finish } = setup({ slow: true });
    writer.move('brightness', 60);
    await tick(20);
    writer.detach();
    writer.attach();
    await tick(20);
    expect(drafts).toEqual([{ brightness: 60 }, null, { brightness: 60 }]);

    await finish();
    writer.observe(visual({ brightness: 60 }));
    expect(drafts.at(-1)).toBeNull();
  });
});

describe('restoring the defaults', () => {
  it('shows them over a draft until they are stored, and writes nothing late', async () => {
    const { writer, drafts, patches, finish } = setup({ slow: true });
    writer.move('brightness', 60);
    writer.move('brightness', 50);
    await tick(20);

    writer.flushNow();
    writer.reset(visual(), Promise.resolve(true));
    await tick(20);
    expect(drafts.at(-1)).toEqual({ brightness: 100 });
    await finish();
    await finish();
    await tick(1000);

    expect(patches()).toEqual([{ brightness: 60 }, { brightness: 50 }]);
    expect(drafts.at(-1)).toBeNull();
  });

  it('drops the draft when the restore fails', async () => {
    const { writer } = setup();
    writer.move('brightness', 60);
    await tick(300);

    writer.reset(visual(), Promise.resolve(false));
    await tick(20);

    expect(writer.getDraft()).toBeNull();
  });
});

describe('the sliders of the text', () => {
  const text = (patch: Partial<ReaderSettingsValues['text']> = {}) => ({
    ...DEFAULT_READER_SETTINGS.text,
    ...patch,
  });
  const both = () => ({ ...visual(), ...text() });

  it('keeps one gap for both sections, and the last value of each', async () => {
    const { writer, writes, patches } = setup();
    writer.observe(both());

    writer.move('brightness', 50);
    writer.move('fontSize', 120);
    writer.move('fontSize', 140);
    writer.move('columnWidthCh', 55);
    await tick(1000);

    expect(patches()).toEqual([{ brightness: 50 }, { fontSize: 140 }, { columnWidthCh: 55 }]);
    expect(writes[1]!.at - writes[0]!.at).toBe(200);
    expect(writes[2]!.at - writes[1]!.at).toBe(200);
  });

  it('covers for the stored value until it arrives', async () => {
    const { writer } = setup();
    writer.observe(both());

    writer.move('fontSize', 130);
    await tick(1000);
    expect(writer.getDraft()).toEqual({ fontSize: 130 });

    writer.observe({ ...both(), fontSize: 130 });
    expect(writer.getDraft()).toBeNull();
  });

  it('restores only the fields of the sections restored', async () => {
    const { writer } = setup();
    writer.observe(both());
    writer.move('brightness', 50);
    writer.move('fontSize', 140);

    writer.reset(text(), Promise.resolve(true));

    expect(writer.getDraft()).toEqual({ brightness: 50, fontSize: 100 });
    await tick(1000);
  });

  it('gives each section its own part of the draft', () => {
    expect(splitSliderDraft({ brightness: 50, fontSize: 140 })).toEqual({
      visual: { brightness: 50 },
      text: { fontSize: 140 },
    });
    expect(splitSliderDraft({ columnWidthCh: 60 })).toEqual({
      visual: null,
      text: { columnWidthCh: 60 },
    });
    expect(splitSliderDraft(null)).toEqual({ visual: null, text: null });
  });
});
