/** The options of spec 18 in the panel: what is shown, the sliders, the zoom and the restore. */
import {
  act,
  cleanup,
  fireEvent,
  render as renderBare,
  screen,
  waitFor,
} from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_READER_SETTINGS } from '@estante/shared';
import {
  LANDSCAPE_QUERY,
  READER_DESKTOP_QUERY,
  TOUCH_ONLY_QUERY,
  TOUCH_QUERY,
} from '../../../app/use-media-query';
import { FEEDBACK_LABELS, READER_OPTIONS_LABELS } from '../../../constants/labels';
import { db, resetDbForTests } from '../../../data/db';
import { readerSettingsRepo, workRepo, type ReaderSettingsValues } from '../../../data/repos';
import { workInput } from '../../../data/repos/test-fixtures';
import { ToastProvider } from '../../../ui';
import { ReaderSettingsPanel } from '../shared/reader-settings-panel';
import { ReaderSettingsForm, type ReaderSettingsFormProps } from './reader-settings-form';

type Visual = ReaderSettingsValues['visual'];

const render = (ui: ReactElement) => renderBare(ui, { wrapper: ToastProvider });

/** A window that answers the media queries given here, and can change them. */
const media = new Set<string>();
const mediaListeners = new Map<string, Set<() => void>>();

function setMedia(query: string, matches: boolean): void {
  if (matches) media.add(query);
  else media.delete(query);
  act(() => mediaListeners.get(query)?.forEach((listener) => listener()));
}

let workId: string;

beforeEach(async () => {
  await resetDbForTests();
  workId = (await workRepo.create(workInput({ kind: 'manga' }))).id;
  media.clear();
  mediaListeners.clear();
  media.add(LANDSCAPE_QUERY);
  vi.spyOn(window, 'matchMedia').mockImplementation((query) => {
    const listeners = mediaListeners.get(query) ?? new Set();
    mediaListeners.set(query, listeners);
    return {
      media: query,
      get matches() {
        return media.has(query);
      },
      addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
      removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
    } as unknown as MediaQueryList;
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const values = (visual: Partial<Visual> = {}): ReaderSettingsValues => ({
  visual: { ...DEFAULT_READER_SETTINGS.visual, ...visual },
  text: { ...DEFAULT_READER_SETTINGS.text },
});

function props(
  visual: Partial<Visual> = {},
  extra: Partial<ReaderSettingsFormProps> = {},
): ReaderSettingsFormProps {
  return { workId, sections: ['visual'], value: values(visual), onDone: vi.fn(), ...extra };
}

const zoomProp = (value = 1) => ({ value, onChange: vi.fn() });
const stored = () => readerSettingsRepo.getForWork(workId);
const button = (name: string) => screen.getByRole('button', { name });
const slider = (name: string) => screen.getByRole<HTMLInputElement>('slider', { name });
const move = (name: string, value: number) =>
  fireEvent.change(slider(name), { target: { value: String(value) } });

/** The names of every option on screen, in order. */
function shownOptions(): string[] {
  return [...document.querySelectorAll('[role="radiogroup"], [role="switch"], input')].map(
    (element) => {
      const labelledBy = element.getAttribute('aria-labelledby');
      return (
        (labelledBy
          ? document.getElementById(labelledBy)?.textContent
          : element.getAttribute('aria-label')) ?? ''
      );
    },
  );
}

/** Fake time for the gap between writes; the database keeps running on the real one. */
function fakeClock(): void {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'Date', 'requestAnimationFrame', 'cancelAnimationFrame'],
  });
}

async function tick(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

/** Records the writes asked of the repo, each with the clock of its start. */
function watchWrites() {
  const write = readerSettingsRepo.updateFields.bind(readerSettingsRepo);
  const writes: { at: number; patch: unknown }[] = [];
  const running: Promise<unknown>[] = [];
  const spy = vi.spyOn(readerSettingsRepo, 'updateFields').mockImplementation((id, change) => {
    const at = Date.now();
    const result = write(id, (current) => {
      const patch = typeof change === 'function' ? change(current) : change;
      writes.push({ at, patch: { ...patch.visual, ...patch.text } });
      return patch;
    });
    running.push(result);
    return result;
  });
  /** Until every write asked so far, and what follows it, is over. */
  async function settled(): Promise<void> {
    let seen = -1;
    while (seen !== running.length) {
      seen = running.length;
      await act(async () => {
        await Promise.allSettled(running);
        for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
      });
    }
  }
  return { spy, writes, patches: () => writes.map((entry) => entry.patch), settled };
}

const PAGED = [
  'Modo de leitura',
  'Direção',
  'Tamanho da imagem',
  'Esticar imagens pequenas',
  'Cortar bordas',
  'Brilho',
  'Filtro quente',
  'Escala de cinza',
  'Fundo',
  'Virar a página a cada',
  'Barra de progresso',
];

const STRIP = [
  'Modo de leitura',
  'Largura da coluna',
  'Espaço entre páginas',
  'Tamanho da imagem',
  'Esticar imagens pequenas',
  'Cortar bordas',
  'Brilho',
  'Filtro quente',
  'Escala de cinza',
  'Fundo',
  'Rolagem automática',
  'Velocidade',
  'Barra de progresso',
  'Passo de rolagem',
  'Estilo de rolagem',
];

describe('the options shown', () => {
  it('shows the options of one page, without zoom outside the reader', () => {
    render(<ReaderSettingsForm {...props()} />);
    expect(shownOptions()).toEqual(PAGED);
  });

  it('adds the offset in double page', () => {
    render(<ReaderSettingsForm {...props({ mode: 'double' })} />);
    expect(shownOptions()).toEqual([PAGED[0], 'Deslocar página dupla', ...PAGED.slice(1)]);
  });

  it('shows the options of the strip', () => {
    render(<ReaderSettingsForm {...props({ mode: 'longStrip' })} />);
    expect(shownOptions()).toEqual(STRIP);
  });

  it('shows the seconds, and no speed, when the strip advances by step', () => {
    render(<ReaderSettingsForm {...props({ mode: 'longStrip', autoScrollMode: 'step' })} />);
    expect(shownOptions()).toContain('Avançar a cada');
    expect(shownOptions()).not.toContain('Velocidade');
  });

  it('hides "Esticar" once the width of the column is set', () => {
    render(<ReaderSettingsForm {...props({ mode: 'longStrip', stripWidth: 60 })} />);
    expect(shownOptions()).not.toContain('Esticar imagens pequenas');
    expect(slider('Largura da coluna')).toHaveAttribute('aria-valuetext', '60%');
  });

  it('hides the width of the column with the original size', () => {
    render(<ReaderSettingsForm {...props({ mode: 'longStrip', fit: 'original' })} />);
    expect(shownOptions()).not.toContain('Largura da coluna');
    expect(screen.getByRole('radio', { name: 'Original' })).toHaveAttribute('aria-checked', 'true');
  });

  it('shows the zoom in the reader, after the size', () => {
    render(<ReaderSettingsForm {...props({}, { zoom: zoomProp(2) })} />);
    expect(shownOptions().slice(2, 4)).toEqual(['Tamanho da imagem', 'Zoom']);
    expect(slider('Zoom')).toHaveAttribute('aria-valuetext', '2,0×');
  });

  it('offers the swipe in the paged views on a touch screen', () => {
    media.add(TOUCH_QUERY);
    render(<ReaderSettingsForm {...props()} />);
    expect(shownOptions()).toEqual([...PAGED, 'Deslizar para virar']);
    // A computer with a touch screen keeps the texts of the mouse and the keyboard.
    expect(screen.getByText('Clique em um trecho para ir até a página.')).toBeInTheDocument();
    expect(screen.getByText(READER_OPTIONS_LABELS.groups.autoReading)).toBeInTheDocument();
  });

  it('says "toque" and leaves the key out where there is only touch', () => {
    media.add(TOUCH_QUERY);
    media.add(TOUCH_ONLY_QUERY);
    render(<ReaderSettingsForm {...props({ mode: 'longStrip' })} />);
    expect(shownOptions()).not.toContain('Deslizar para virar');
    expect(screen.getByText('Toque em um trecho para ir até a página.')).toBeInTheDocument();
    expect(screen.getByText(READER_OPTIONS_LABELS.groups.autoReadingTouch)).toBeInTheDocument();
  });

  it('names the switches after their titles, described by their hints, and saves them', async () => {
    media.add(TOUCH_QUERY);
    render(<ReaderSettingsForm {...props({ mode: 'double' })} />);
    const switches = [
      ['Deslocar página dupla', READER_OPTIONS_LABELS.doubleOffsetHint],
      ['Esticar imagens pequenas', READER_OPTIONS_LABELS.stretchSmallHint],
      ['Cortar bordas', READER_OPTIONS_LABELS.cropBordersHint],
      ['Filtro quente', READER_OPTIONS_LABELS.warmFilterHint],
      ['Escala de cinza', READER_OPTIONS_LABELS.grayscaleHint],
      ['Deslizar para virar', READER_OPTIONS_LABELS.swipeToTurnHint],
    ] as const;

    for (const [name, description] of switches) {
      const control = screen.getByRole('switch', { name });
      expect(control).toHaveAccessibleDescription(description);
      const checked = control.getAttribute('aria-checked') === 'true';
      fireEvent.click(control);
      expect(control).toHaveAttribute('aria-checked', String(!checked));
    }

    await waitFor(async () =>
      expect(await stored()).toEqual(
        values({
          doubleOffset: true,
          stretchSmall: true,
          cropBorders: true,
          warmFilter: true,
          grayscale: true,
          swipeToTurn: false,
        }),
      ),
    );
  });

  it('saves how the strip scrolls', async () => {
    render(<ReaderSettingsForm {...props({ mode: 'longStrip' })} />);
    fireEvent.click(screen.getByRole('radio', { name: 'Instantâneo' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Por passo' }));

    await waitFor(async () =>
      expect((await stored()).visual).toMatchObject({
        scrollStyle: 'instant',
        autoScrollMode: 'step',
      }),
    );
  });
});

describe('a window that cannot show the double page', () => {
  it('shows one page with the hint, and writes nothing by showing it or turning', async () => {
    await readerSettingsRepo.save(workId, values({ mode: 'double' }));
    const rows = await db.readerSettings.toArray();
    media.delete(LANDSCAPE_QUERY);
    const writes = vi.spyOn(readerSettingsRepo, 'updateFields');
    const view = render(<ReaderSettingsForm {...props({ mode: 'double' })} />);

    expect(screen.queryByRole('radio', { name: 'Página dupla' })).not.toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Página única' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    expect(screen.getByRole('radiogroup', { name: 'Modo de leitura' })).toHaveAccessibleDescription(
      READER_OPTIONS_LABELS.doubleNeedsLandscape,
    );
    expect(shownOptions()).not.toContain('Deslocar página dupla');

    setMedia(LANDSCAPE_QUERY, true);
    expect(screen.getByRole('radio', { name: 'Página dupla' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    expect(screen.queryByText(READER_OPTIONS_LABELS.doubleNeedsLandscape)).not.toBeInTheDocument();
    setMedia(LANDSCAPE_QUERY, false);
    view.unmount();

    expect(writes).not.toHaveBeenCalled();
    expect(await db.readerSettings.toArray()).toEqual(rows);
  });
});

describe('the sliders', () => {
  beforeEach(fakeClock);

  it('writes at most five times a second during a drag, and the last value after it', async () => {
    const watch = watchWrites();
    const onDraft = vi.fn();
    render(<ReaderSettingsForm {...props({}, { onDraft })} />);

    // Two seconds, one movement every 16 ms.
    for (let step = 0; step < 125; step += 1) {
      move('Brilho', 30 + (step % 61));
      await tick(16);
      await watch.settled();
    }
    fireEvent.pointerUp(slider('Brilho'));
    fireEvent.blur(slider('Brilho'));
    await tick(200);
    await watch.settled();

    const times = watch.writes.map((entry) => entry.at);
    expect(times.slice(1).every((at, index) => at - times[index]! >= 200)).toBe(true);
    expect(times.filter((at) => at < times[0]! + 1000).length).toBeLessThanOrEqual(5);
    expect(watch.writes.length).toBeGreaterThanOrEqual(8);
    expect(watch.writes.length).toBeLessThanOrEqual(11);
    const last = 30 + (124 % 61);
    expect(watch.patches().at(-1)).toEqual({ brightness: last });
    expect((await stored()).visual.brightness).toBe(last);
    // The pages followed: more often than the writes, never more than once per movement.
    expect(onDraft.mock.calls.length).toBeGreaterThan(watch.writes.length);
    expect(onDraft.mock.calls.length).toBeLessThanOrEqual(126);
  });

  it('shows the text and the thumb at once', () => {
    render(<ReaderSettingsForm {...props()} />);
    move('Brilho', 55);
    move('Brilho', 40);

    expect(slider('Brilho')).toHaveValue('40');
    expect(slider('Brilho')).toHaveAttribute('aria-valuetext', '40%');
    expect(screen.getByText('40%')).toBeInTheDocument();
  });

  it('gives the pages the newest value once per frame, and lets go when it is stored', async () => {
    const watch = watchWrites();
    const onDraft = vi.fn();
    const given = props({}, { onDraft });
    const view = render(<ReaderSettingsForm {...given} />);

    move('Brilho', 80);
    move('Brilho', 70);
    expect(onDraft).not.toHaveBeenCalled();
    await tick(20);
    expect(onDraft.mock.calls).toEqual([[{ brightness: 70 }]]);

    await tick(200);
    await watch.settled();
    // Stored, but the screens do not have it yet: nothing flickers back.
    expect(onDraft).not.toHaveBeenCalledWith(null);

    view.rerender(<ReaderSettingsForm {...given} value={await stored()} />);
    expect(onDraft.mock.calls.at(-1)).toEqual([null]);
    expect(slider('Brilho')).toHaveValue('70');
  });

  it.each<[string, (unmount: () => void) => void]>([
    ['the panel closes', (unmount) => unmount()],
    ['the page is left', () => void window.dispatchEvent(new Event('pagehide'))],
    [
      'the page is hidden',
      () => {
        vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
        document.dispatchEvent(new Event('visibilitychange'));
      },
    ],
  ])('writes the last value at once when %s in the middle of a drag', async (_name, leave) => {
    const watch = watchWrites();
    const view = render(<ReaderSettingsForm {...props()} />);
    move('Brilho', 80);
    move('Brilho', 65);

    act(() => leave(view.unmount));
    await watch.settled();

    expect(watch.patches()).toEqual([{ brightness: 80 }, { brightness: 65 }]);
    expect((await stored()).visual.brightness).toBe(65);
  });

  it('waits for a slow write, and then writes only the newest value', async () => {
    const write = readerSettingsRepo.updateFields.bind(readerSettingsRepo);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const update = vi
      .spyOn(readerSettingsRepo, 'updateFields')
      .mockImplementation(async (id, change) => {
        await gate;
        return write(id, change);
      });
    render(<ReaderSettingsForm {...props()} />);

    move('Brilho', 90);
    move('Brilho', 80);
    move('Brilho', 70);
    await tick(3000);
    expect(update).toHaveBeenCalledTimes(1);

    release();
    await act(async () => {
      await update.mock.results[0]!.value;
    });
    await tick(1000);
    expect(update).toHaveBeenCalledTimes(2);
    await act(async () => {
      await update.mock.results[1]!.value;
    });
    expect((await stored()).visual.brightness).toBe(70);
  });

  it('drops the draft and shows what is stored when the write fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(readerSettingsRepo, 'updateFields').mockRejectedValueOnce(new Error('disk'));
    const onDraft = vi.fn();
    render(<ReaderSettingsForm {...props({}, { onDraft })} />);

    move('Brilho', 50);
    await tick(20);
    await tick(20);

    expect(screen.getByText(FEEDBACK_LABELS.readerSettingsFailed)).toBeInTheDocument();
    expect(slider('Brilho')).toHaveValue('100');
    expect(onDraft.mock.calls.at(-1) ?? [null]).toEqual([null]);
  });

  it('keeps the last values of two sliders used one right after the other', async () => {
    const watch = watchWrites();
    render(<ReaderSettingsForm {...props({ mode: 'longStrip' })} />);

    move('Brilho', 50);
    move('Espaço entre páginas', 8);
    move('Passo de rolagem', 40);
    move('Velocidade', 300);
    move('Espaço entre páginas', 16);
    for (let turn = 0; turn < 5; turn += 1) {
      await tick(200);
      await watch.settled();
    }

    expect((await stored()).visual).toMatchObject({
      brightness: 50,
      stripGap: 16,
      scrollStep: 40,
      autoScrollSpeed: 300,
    });
    expect(watch.writes).toHaveLength(4);
  });

  it('starts "Largura da coluna" at the width in use, and saves a number on the first movement', async () => {
    await readerSettingsRepo.save(workId, values({ mode: 'longStrip' }));
    const watch = watchWrites();
    vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(1500);
    render(<ReaderSettingsForm {...props({ mode: 'longStrip' })} />);
    // Automatic is 900 px of 1500.
    expect(slider('Largura da coluna')).toHaveValue('60');
    expect(slider('Largura da coluna')).toHaveAttribute('aria-valuetext', 'Automática');
    expect(watch.spy).not.toHaveBeenCalled();

    move('Largura da coluna', 61);
    await watch.settled();

    expect(screen.getByText('61%')).toBeInTheDocument();
    expect((await stored()).visual.stripWidth).toBe(61);
  });

  it('keeps the keys of a slider away from the reader, and lets Esc through', () => {
    const heard = vi.fn();
    window.addEventListener('keydown', heard);
    render(<ReaderSettingsForm {...props()} />);

    for (const key of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End']) {
      // Not cancelled: the slider moves by itself.
      expect(fireEvent.keyDown(slider('Brilho'), { key })).toBe(true);
    }
    // Space scrolls nothing.
    expect(fireEvent.keyDown(slider('Brilho'), { key: ' ' })).toBe(false);
    expect(heard).not.toHaveBeenCalled();
    fireEvent.keyDown(slider('Brilho'), { key: 'Escape' });
    expect(heard).toHaveBeenCalledTimes(1);
    window.removeEventListener('keydown', heard);
  });
});

describe('"Restaurar padrões" and the sliders', () => {
  beforeEach(fakeClock);

  async function restoreAfter(wait: number) {
    const before = values({ brightness: 90 });
    await readerSettingsRepo.save(workId, before);
    const watch = watchWrites();
    const onDraft = vi.fn();
    const given = { ...props({}, { onDraft }), value: before };
    render(<ReaderSettingsForm {...given} />);

    move('Brilho', 60);
    await watch.settled();
    move('Brilho', 45);
    await tick(wait);
    await watch.settled();
    fireEvent.click(button('Restaurar padrões'));
    expect(slider('Brilho')).toHaveValue('100');
    await tick(20);
    await watch.settled();
    await tick(1000);
    await watch.settled();
    return { watch, onDraft };
  }

  it.each([
    ['during a drag', 20],
    ['after one', 1000],
  ])('lets the defaults win %s, and "Desfazer" gives back the last value', async (_name, wait) => {
    const { watch, onDraft } = await restoreAfter(wait);

    expect((await stored()).visual).toEqual(DEFAULT_READER_SETTINGS.visual);
    // The pages never go back to a value of the drag.
    const given = onDraft.mock.calls.map(([patch]) => patch);
    const restored = given.findIndex((patch) => patch?.brightness === 100);
    expect(given.slice(restored + 1).every((patch) => patch === null)).toBe(true);

    fireEvent.click(button(FEEDBACK_LABELS.undo));
    await watch.settled();
    expect((await stored()).visual.brightness).toBe(45);
  });
});

describe('the sliders of the text', () => {
  beforeEach(fakeClock);
  beforeEach(() => media.add(READER_DESKTOP_QUERY));

  const textProps = (extra: Partial<ReaderSettingsFormProps> = {}) =>
    props({}, { sections: ['text'], ...extra });

  it('gives the book the newest value while it moves, and writes it under the same rules', async () => {
    const watch = watchWrites();
    const onDraft = vi.fn();
    const onTextDraft = vi.fn();
    const given = textProps({ onDraft, onTextDraft });
    const view = render(<ReaderSettingsForm {...given} />);

    move('Tamanho da letra', 140);
    move('Tamanho da letra', 160);
    move('Largura da coluna', 55);
    await tick(20);
    expect(onTextDraft.mock.calls.at(-1)).toEqual([{ fontSize: 160, columnWidthCh: 55 }]);
    for (let turn = 0; turn < 3; turn += 1) {
      await tick(200);
      await watch.settled();
    }

    expect(watch.patches()).toEqual([{ fontSize: 140 }, { fontSize: 160 }, { columnWidthCh: 55 }]);
    const times = watch.writes.map((write) => write.at);
    expect(times.slice(1).every((at, index) => at - times[index]! >= 200)).toBe(true);
    view.rerender(<ReaderSettingsForm {...given} value={await stored()} />);
    expect(onTextDraft.mock.calls.at(-1)).toEqual([null]);
    // Nothing of the visual reader moved.
    expect(onDraft.mock.calls.every(([patch]) => patch === null)).toBe(true);
  });

  it.each<[string, (unmount: () => void) => void]>([
    ['the panel closes', (unmount) => unmount()],
    ['the page is left', () => void window.dispatchEvent(new Event('pagehide'))],
  ])('writes the last size at once when %s in the middle of a drag', async (_name, leave) => {
    const watch = watchWrites();
    const view = render(<ReaderSettingsForm {...textProps()} />);
    move('Tamanho da letra', 140);
    move('Tamanho da letra', 170);

    act(() => leave(view.unmount));
    await watch.settled();

    expect((await stored()).text.fontSize).toBe(170);
  });

  it('lets the defaults win during a drag, and "Desfazer" gives back the last value', async () => {
    const before = { ...values(), text: { ...values().text, fontSize: 130 } };
    await readerSettingsRepo.save(workId, before);
    const watch = watchWrites();
    render(<ReaderSettingsForm {...textProps({ value: before })} />);

    move('Tamanho da letra', 150);
    await watch.settled();
    move('Tamanho da letra', 180);
    fireEvent.click(button('Restaurar padrões'));
    expect(slider('Tamanho da letra')).toHaveValue('100');
    for (let turn = 0; turn < 3; turn += 1) {
      await tick(500);
      await watch.settled();
    }
    expect((await stored()).text).toEqual(DEFAULT_READER_SETTINGS.text);
    expect((await stored()).text.progressBar).toBeNull();

    fireEvent.click(button(FEEDBACK_LABELS.undo));
    await watch.settled();
    expect((await stored()).text.fontSize).toBe(180);
  });
});

describe('the zoom', () => {
  beforeEach(fakeClock);

  it('is given once per frame and never written', async () => {
    const writes = vi.spyOn(readerSettingsRepo, 'updateFields');
    const zoom = zoomProp();
    render(<ReaderSettingsForm {...props({}, { zoom })} />);

    move('Zoom', 1.5);
    move('Zoom', 2.3);
    expect(screen.getByText('2,3×')).toBeInTheDocument();
    expect(zoom.onChange).not.toHaveBeenCalled();
    await tick(20);

    expect(zoom.onChange.mock.calls).toEqual([[2.3]]);
    expect(writes).not.toHaveBeenCalled();
  });

  it('keeps the last position when the panel closes in the middle of a drag', () => {
    const zoom = zoomProp();
    const view = render(<ReaderSettingsForm {...props({}, { zoom })} />);
    move('Zoom', 2);
    view.unmount();

    expect(zoom.onChange.mock.calls).toEqual([[2]]);
  });

  it('goes back to 1.0× with the restore, and "Desfazer" leaves it there', async () => {
    const watch = watchWrites();
    await readerSettingsRepo.save(workId, values({ grayscale: true }));
    const zoom = zoomProp(2);
    render(<ReaderSettingsForm {...props({ grayscale: true }, { zoom })} />);
    // A movement still waiting for its frame does not come after the restore.
    move('Zoom', 2.8);
    fireEvent.click(button('Restaurar padrões'));
    await tick(50);
    await watch.settled();

    expect(zoom.onChange.mock.calls).toEqual([[1]]);
    fireEvent.click(button(FEEDBACK_LABELS.undo));
    await watch.settled();
    expect((await stored()).visual.grayscale).toBe(true);
    expect(zoom.onChange.mock.calls).toEqual([[1]]);
  });
});

describe('the panel of the reader', () => {
  beforeEach(fakeClock);

  // jsdom has no modal dialog, which the sheet of the small screens opens.
  const { showModal, close } = HTMLDialogElement.prototype;
  beforeEach(() => {
    HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
      this.setAttribute('open', '');
    };
    HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
      this.removeAttribute('open');
    };
  });
  afterEach(() => {
    cleanup();
    Object.assign(HTMLDialogElement.prototype, { showModal, close });
  });

  it.each(['desktop', 'phone'] as const)(
    'starts "Largura da coluna" at the share of the given reading area, not of the window (%s)',
    async (layout) => {
      await readerSettingsRepo.save(workId, values({ mode: 'longStrip' }));
      const watch = watchWrites();
      vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(1440);
      render(
        <ReaderSettingsPanel
          open
          layout={layout}
          workId={workId}
          sections={['visual']}
          value={values({ mode: 'longStrip', fit: 'screen' })}
          stageWidth={1020}
          onClose={vi.fn()}
        />,
      );
      // Automatic is 900 px of 1020.
      expect(slider('Largura da coluna')).toHaveValue('88');

      // One step to the right, from wherever the thumb is.
      slider('Largura da coluna').stepUp();
      fireEvent.input(slider('Largura da coluna'));
      await watch.settled();

      expect(watch.patches()).toEqual([{ stripWidth: 89 }]);
    },
  );

  it('passes on the zoom and the draft, and lets the draft go after it closed', async () => {
    media.add('(min-width: 1024px)');
    const watch = watchWrites();
    const onDraft = vi.fn();
    const panel = (open: boolean, value: ReaderSettingsValues) => (
      <ReaderSettingsPanel
        open={open}
        layout="desktop"
        workId={workId}
        sections={['visual']}
        value={value}
        zoom={zoomProp()}
        onDraft={onDraft}
        onClose={vi.fn()}
      />
    );
    const view = render(panel(true, values()));
    expect(slider('Zoom')).toBeInTheDocument();

    move('Brilho', 70);
    await tick(20);
    move('Brilho', 55);
    view.rerender(panel(false, values()));
    await watch.settled();
    await tick(500);
    await watch.settled();

    expect((await stored()).visual.brightness).toBe(55);
    expect(onDraft).not.toHaveBeenCalledWith(null);
    // The live query arrives with the panel closed.
    view.rerender(panel(false, values({ brightness: 55 })));
    expect(onDraft.mock.calls.at(-1)).toEqual([null]);
  });
});
