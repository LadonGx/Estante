import {
  act,
  fireEvent,
  render as renderBare,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { useEffect, type ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_APP_SETTINGS, DEFAULT_READER_SETTINGS } from '@estante/shared';
import { READER_DESKTOP_QUERY } from '../../../app/use-media-query';
import { FEEDBACK_LABELS, READER_OPTIONS_LABELS } from '../../../constants/labels';
import { db, resetDbForTests } from '../../../data/db';
import { appSettingsRepo, readerSettingsRepo, workRepo } from '../../../data/repos';
import type { ReaderSettingsValues } from '../../../data/repos';
import { workInput } from '../../../data/repos/test-fixtures';
import { ToastProvider, useToast, type ToastContextValue } from '../../../ui';
import { ReaderSettingsForm, type ReaderSettingsSection } from './reader-settings-form';
import { saveReaderSettings, type ReaderSettingsPatch } from './save-reader-settings';

/** The toasts of the rendered provider, for writes made outside the form (the mode button). */
let toast: ToastContextValue;
function ToastProbe(): null {
  const context = useToast();
  useEffect(() => {
    toast = context;
  }, [context]);
  return null;
}

/** The form tells a failed save through a toast. */
const render = (ui: ReactElement) =>
  renderBare(ui, {
    wrapper: ({ children }) => (
      <ToastProvider>
        <ToastProbe />
        {children}
      </ToastProvider>
    ),
  });

interface FormProps {
  workId: string;
  sections: ReaderSettingsSection[];
  value: ReaderSettingsValues;
  onDone: () => void;
  hint?: boolean;
}

const DEFAULT_VALUES: ReaderSettingsValues = {
  visual: { ...DEFAULT_READER_SETTINGS.visual },
  text: { ...DEFAULT_READER_SETTINGS.text },
};

const CUSTOM_VALUES: ReaderSettingsValues = {
  visual: {
    ...DEFAULT_READER_SETTINGS.visual,
    mode: 'longStrip',
    direction: 'rtl',
    background: 'oled',
    fit: 'width',
  },
  text: {
    ...DEFAULT_READER_SETTINGS.text,
    theme: 'sepia',
    font: 'sans',
    fontSize: 140,
    columnWidthCh: 60,
  },
};

function values(
  visual: Partial<ReaderSettingsValues['visual']> = {},
  text: Partial<ReaderSettingsValues['text']> = {},
): ReaderSettingsValues {
  return {
    visual: { ...DEFAULT_VALUES.visual, ...visual },
    text: { ...DEFAULT_VALUES.text, ...text },
  };
}

function formProps(
  workId: string,
  sections: ReaderSettingsSection[],
  value: ReaderSettingsValues = values(),
): FormProps {
  return { workId, sections, value, onDone: vi.fn() };
}

async function createWork(): Promise<string> {
  const work = await workRepo.create(workInput({ kind: 'manga' }));
  return work.id;
}

async function waitForStored(workId: string, expected: ReaderSettingsValues): Promise<void> {
  await waitFor(async () => {
    expect(await readerSettingsRepo.getForWork(workId)).toEqual(expected);
  });
}

async function syncValue(result: ReturnType<typeof render>, props: FormProps): Promise<void> {
  const value = await readerSettingsRepo.getForWork(props.workId);
  result.rerender(<ReaderSettingsForm {...props} value={value} />);
}

/** A write made by another control of the screen, as the mode button does. */
async function writeElsewhere(workId: string, patch: ReaderSettingsPatch): Promise<void> {
  await act(async () => {
    await saveReaderSettings(workId, () => patch, toast);
  });
}

const radio = (name: string) => screen.getByRole('radio', { name });
const button = (name: string) => screen.getByRole('button', { name });
const expectChecked = (name: string, checked = true) =>
  expect(radio(name)).toHaveAttribute('aria-checked', String(checked));
const checkedIn = (group: string): string | null =>
  within(screen.getByRole('radiogroup', { name: group }))
    .queryAllByRole('radio', { checked: true })
    .map((option) => option.getAttribute('aria-label') ?? option.textContent)
    .join() || null;

const slider = (name: string) => screen.getByRole<HTMLInputElement>('slider', { name });
const moveSlider = (name: string, value: number) =>
  fireEvent.change(slider(name), { target: { value: String(value) } });
const letterSize = (value: number) => moveSlider('Tamanho da letra', value);
const expectLetterSize = (value: number) => {
  expect(slider('Tamanho da letra')).toHaveValue(String(value));
  expect(slider('Tamanho da letra')).toHaveAttribute('aria-valuetext', `${value}%`);
};

/** Only the window of a computer has the width of the column among the options. */
function onWindow(computer: boolean): void {
  vi.spyOn(window, 'matchMedia').mockImplementation(
    (media) =>
      ({
        media,
        matches: computer && media === READER_DESKTOP_QUERY,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }) as unknown as MediaQueryList,
  );
}

beforeEach(async () => {
  vi.restoreAllMocks();
  await resetDbForTests();
});

describe('ReaderSettingsForm', () => {
  it('tells a failed save, goes back to what is stored and saves it on "Tentar de novo"', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const workId = await createWork();
    const update = vi
      .spyOn(readerSettingsRepo, 'updateFields')
      .mockRejectedValueOnce(new DOMException('full', 'QuotaExceededError'));
    render(<ReaderSettingsForm {...formProps(workId, ['visual'])} />);

    fireEvent.click(radio('Rolagem'));
    expectChecked('Rolagem');

    const retry = await screen.findByRole('button', { name: FEEDBACK_LABELS.retry });
    expect(screen.getByText(FEEDBACK_LABELS.noSpace)).toBeInTheDocument();
    // The control goes back right after the toast: not necessarily in the same tick.
    await waitFor(() => expectChecked('Rolagem', false));
    fireEvent.click(retry);

    await waitForStored(workId, values({ mode: 'longStrip' }));
    await waitFor(() => expectChecked('Rolagem'));
    expect(update).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('button', { name: FEEDBACK_LABELS.retry })).not.toBeInTheDocument();
    update.mockRestore();
  });

  it('writes only the chosen field from every visual control', async () => {
    const workId = await createWork();
    await readerSettingsRepo.save(workId, values({ brightness: 70 }, { theme: 'sepia' }));
    const props = formProps(workId, ['visual'], await readerSettingsRepo.getForWork(workId));
    render(<ReaderSettingsForm {...props} />);

    // Before the mode: the strip has no direction.
    fireEvent.click(radio('Para a esquerda'));
    fireEvent.click(radio('Rolagem'));
    fireEvent.click(radio('OLED'));
    fireEvent.click(radio('Largura'));
    fireEvent.click(radio('Topo'));

    await waitForStored(
      workId,
      values(
        {
          brightness: 70,
          mode: 'longStrip',
          direction: 'rtl',
          background: 'oled',
          fit: 'width',
          progressBar: 'top',
        },
        { theme: 'sepia' },
      ),
    );
  });

  it('writes only the chosen field from every text control', async () => {
    onWindow(true);
    const workId = await createWork();
    const visual = { mode: 'longStrip', direction: 'ltr', background: 'oled' } as const;
    await readerSettingsRepo.save(workId, values(visual));
    const props = formProps(workId, ['text'], await readerSettingsRepo.getForWork(workId));
    const result = render(<ReaderSettingsForm {...props} />);

    fireEvent.click(radio('Sépia'));
    await waitForStored(workId, values(visual, { theme: 'sepia' }));
    await syncValue(result, props);

    fireEvent.click(radio('Sem serifa'));
    await waitForStored(workId, values(visual, { theme: 'sepia', font: 'sans' }));
    await syncValue(result, props);

    letterSize(110);
    await waitForStored(workId, values(visual, { theme: 'sepia', font: 'sans', fontSize: 110 }));
    await syncValue(result, props);
    expectLetterSize(110);

    moveSlider('Largura da coluna', 60);
    await waitForStored(
      workId,
      values(visual, { theme: 'sepia', font: 'sans', fontSize: 110, columnWidthCh: 60 }),
    );
    await syncValue(result, props);
    expect(screen.getByText('60 letras')).toBeInTheDocument();

    fireEvent.click(radio('Topo'));
    await waitForStored(
      workId,
      values(visual, {
        theme: 'sepia',
        font: 'sans',
        fontSize: 110,
        columnWidthCh: 60,
        progressBar: 'top',
      }),
    );
  });

  it('maps "Automática" to no direction of its own, both ways', async () => {
    const workId = await createWork();
    render(<ReaderSettingsForm {...formProps(workId, ['visual'])} />);
    expectChecked('Automática');

    fireEvent.click(radio('Para a direita'));
    await waitForStored(workId, values({ direction: 'ltr' }));
    expectChecked('Para a direita');

    fireEvent.click(radio('Automática'));
    await waitForStored(workId, DEFAULT_VALUES);
    expectChecked('Automática');
  });

  it('keeps the long accessible names of the directions beside the short texts', async () => {
    const workId = await createWork();
    render(<ReaderSettingsForm {...formProps(workId, ['visual'])} />);

    expect(within(radio('Para a esquerda')).getByText('Esquerda')).toBeInTheDocument();
    expect(within(radio('Para a direita')).getByText('Direita')).toBeInTheDocument();
  });

  it('groups the visual options as in the image, and shows only the sections asked for', async () => {
    const workId = await createWork();
    const props = formProps(workId, ['visual']);
    const result = render(<ReaderSettingsForm {...props} />);

    expect(screen.getAllByRole('heading').map((heading) => heading.textContent)).toEqual([
      'Exibição',
      'Leitura automática, começa no ▶ ou na tecla P',
      'Controles',
    ]);
    expect(screen.getAllByRole('radiogroup').map((group) => accessibleName(group))).toEqual([
      'Modo de leitura',
      'Direção',
      'Tamanho da imagem',
      'Fundo',
      'Barra de progresso',
    ]);
    expect(screen.getByText('Clique em um trecho para ir até a página.')).toBeInTheDocument();
    expect(screen.getAllByRole('slider').map((slider) => accessibleName(slider))).toEqual([
      'Brilho',
      'Virar a página a cada',
    ]);

    onWindow(false);
    result.rerender(<ReaderSettingsForm {...props} key="phone" sections={['text']} />);

    expect(screen.getAllByRole('heading').map((heading) => heading.textContent)).toEqual([
      'Controles',
    ]);
    expect(screen.getAllByRole('radiogroup').map((group) => accessibleName(group))).toEqual([
      'Tema da página',
      'Fonte',
      'Barra de progresso',
    ]);
    // Not a computer: no width of the column.
    expect(screen.getAllByRole('slider').map((each) => accessibleName(each))).toEqual([
      'Tamanho da letra',
    ]);
    expect(screen.queryByText(/mostra a página/)).not.toBeInTheDocument();
  });

  it('gives the width of the column only to a computer', async () => {
    onWindow(true);
    const workId = await createWork();
    render(<ReaderSettingsForm {...formProps(workId, ['text'])} />);

    expect(slider('Largura da coluna')).toHaveAttribute('min', '50');
    expect(slider('Largura da coluna')).toHaveAttribute('max', '72');
  });

  it('tells the two sections apart, also by name', async () => {
    onWindow(true);
    const workId = await createWork();
    await readerSettingsRepo.save(workId, values({ mode: 'longStrip' }));
    const value = await readerSettingsRepo.getForWork(workId);
    render(<ReaderSettingsForm {...formProps(workId, ['visual', 'text'], value)} />);

    expect(screen.getAllByRole('heading', { level: 3 }).map((each) => each.textContent)).toEqual(
      expect.arrayContaining(['Controles', 'Texto']),
    );
    expect(slider('Largura da coluna')).toHaveAttribute('aria-valuetext', 'Automática');
    expect(slider('Texto Largura da coluna')).toHaveAttribute('aria-valuetext', '66 letras');

    const visualBar = screen.getByRole('radiogroup', { name: 'Barra de progresso' });
    const textBar = screen.getByRole('radiogroup', { name: 'Texto Barra de progresso' });
    fireEvent.click(within(textBar).getByRole('radio', { name: 'Topo' }));
    await waitForStored(workId, values({ mode: 'longStrip' }, { progressBar: 'top' }));
    fireEvent.click(within(visualBar).getByRole('radio', { name: 'Direita' }));
    await waitForStored(
      workId,
      values({ mode: 'longStrip', progressBar: 'right' }, { progressBar: 'top' }),
    );
  });

  it('shows a stored double as one page where it does not fit, and writes over it only when chosen', async () => {
    // A window that is not wider than tall: no query matches.
    vi.spyOn(window, 'matchMedia').mockImplementation(
      (media) =>
        ({
          media,
          matches: false,
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
        }) as unknown as MediaQueryList,
    );
    const workId = await createWork();
    await readerSettingsRepo.save(workId, values({ mode: 'double', fit: 'original' }));
    const props = formProps(workId, ['visual'], await readerSettingsRepo.getForWork(workId));
    render(<ReaderSettingsForm {...props} />);

    expectChecked('Página única');
    expectChecked('Original');

    fireEvent.click(radio('OLED'));
    await waitForStored(workId, values({ mode: 'double', fit: 'original', background: 'oled' }));

    fireEvent.click(radio('Página única'));
    await waitForStored(workId, values({ mode: 'single', fit: 'original', background: 'oled' }));
  });

  it('puts the same hint at the top whatever the sections', async () => {
    const workId = await createWork();
    const props = formProps(workId, ['visual', 'text']);
    const result = render(<ReaderSettingsForm {...props} />);
    expect(screen.getByText('Salvas só para esta obra.')).toBeInTheDocument();

    result.rerender(<ReaderSettingsForm {...props} sections={['text']} />);
    expect(screen.getByText('Salvas só para esta obra.')).toBeInTheDocument();

    result.rerender(<ReaderSettingsForm {...props} hint={false} />);
    expect(screen.queryByText(/para esta obra/)).not.toBeInTheDocument();
  });

  it.each([[['visual']], [['text']], [['visual', 'text']]] as ReaderSettingsSection[][][])(
    'has one footer with "Restaurar padrões" and "Concluir" (%j)',
    async (sections) => {
      const workId = await createWork();
      const props = formProps(workId, sections);
      render(<ReaderSettingsForm {...props} />);

      expect(screen.getAllByRole('button', { name: 'Restaurar padrões' })).toHaveLength(1);
      expect(screen.getAllByRole('button', { name: 'Concluir' })).toHaveLength(1);
      fireEvent.click(button('Concluir'));
      expect(props.onDone).toHaveBeenCalledTimes(1);
      // "Concluir" only closes: nothing is written.
      expect(await readerSettingsRepo.getByWork(workId)).toBeUndefined();
    },
  );

  it('Restaurar padrões stores the defaults with direction null for both sections', async () => {
    const workId = await createWork();
    await readerSettingsRepo.save(workId, CUSTOM_VALUES);
    const props = formProps(
      workId,
      ['visual', 'text'],
      await readerSettingsRepo.getForWork(workId),
    );
    render(<ReaderSettingsForm {...props} />);

    fireEvent.click(button('Restaurar padrões'));

    // On screen at once.
    expectChecked('Página única');
    expectLetterSize(100);
    await waitForStored(workId, DEFAULT_VALUES);
    expect((await readerSettingsRepo.getForWork(workId)).visual.direction).toBeNull();
    expect(await screen.findByText(READER_OPTIONS_LABELS.restored)).toBeInTheDocument();
  });

  it('Restaurar padrões only resets the shown section', async () => {
    const workId = await createWork();
    await readerSettingsRepo.save(workId, CUSTOM_VALUES);
    const props = formProps(workId, ['visual'], await readerSettingsRepo.getForWork(workId));
    const result = render(<ReaderSettingsForm {...props} />);

    fireEvent.click(button('Restaurar padrões'));
    await waitForStored(workId, {
      visual: { ...DEFAULT_READER_SETTINGS.visual },
      text: CUSTOM_VALUES.text,
    });
    // The live query brings the restore back before anything else changes.
    await syncValue(result, props);

    await readerSettingsRepo.save(workId, CUSTOM_VALUES);
    const textOnlyValue = await readerSettingsRepo.getForWork(workId);
    result.rerender(<ReaderSettingsForm {...props} sections={['text']} value={textOnlyValue} />);

    fireEvent.click(button('Restaurar padrões'));
    await waitForStored(workId, {
      visual: CUSTOM_VALUES.visual,
      text: { ...DEFAULT_READER_SETTINGS.text },
    });
  });

  it('shows what "Desfazer" gives back', async () => {
    const workId = await createWork();
    await readerSettingsRepo.save(workId, CUSTOM_VALUES);
    const props = formProps(workId, ['visual'], await readerSettingsRepo.getForWork(workId));
    render(<ReaderSettingsForm {...props} />);

    fireEvent.click(button('Restaurar padrões'));
    fireEvent.click(await screen.findByRole('button', { name: FEEDBACK_LABELS.undo }));

    await waitForStored(workId, CUSTOM_VALUES);
    await waitFor(() => expectChecked('Rolagem'));
    expectChecked('Largura');
  });

  it('has the size of the letter from 50 to 300 in steps of 10', async () => {
    const workId = await createWork();
    await readerSettingsRepo.save(workId, values({}, { fontSize: 300 }));
    const props = formProps(workId, ['text'], await readerSettingsRepo.getForWork(workId));
    const result = render(<ReaderSettingsForm {...props} />);

    expect(slider('Tamanho da letra')).toHaveAttribute('min', '50');
    expect(slider('Tamanho da letra')).toHaveAttribute('max', '300');
    expect(slider('Tamanho da letra')).toHaveAttribute('step', '10');
    expectLetterSize(300);

    letterSize(290);
    await waitForStored(workId, values({}, { fontSize: 290 }));
    await syncValue(result, props);
    expectLetterSize(290);

    result.rerender(<ReaderSettingsForm {...props} value={values({}, { fontSize: 50 })} />);
    expectLetterSize(50);
  });

  it('shows two quick font size changes at once and stores the last', async () => {
    const workId = await createWork();
    render(<ReaderSettingsForm {...formProps(workId, ['text'])} />);

    letterSize(110);
    letterSize(120);

    expectLetterSize(120);
    await waitForStored(workId, values({}, { fontSize: 120 }));
  });

  it('ignores a late value from an earlier save until its own save comes back', async () => {
    const workId = await createWork();
    const props = formProps(workId, ['text']);
    const result = render(<ReaderSettingsForm {...props} />);

    letterSize(110);
    letterSize(120);
    // The live query of the first save (110) arrives after the second movement (120).
    result.rerender(<ReaderSettingsForm {...props} value={values({}, { fontSize: 110 })} />);
    expectLetterSize(120);

    letterSize(130);
    expectLetterSize(130);
    await waitForStored(workId, values({}, { fontSize: 130 }));

    // Once the writes are over, the form follows the caller again.
    await act(async () => {});
    await syncValue(result, props);
    expectLetterSize(130);
    result.rerender(<ReaderSettingsForm {...props} value={values({}, { fontSize: 90 })} />);
    expectLetterSize(90);
  });

  it('keeps the newer size when an older save fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const workId = await createWork();
    let failFirst!: (error: Error) => void;
    const update = vi.spyOn(readerSettingsRepo, 'updateFields').mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          failFirst = reject;
        }),
    );
    render(<ReaderSettingsForm {...formProps(workId, ['text'])} />);

    letterSize(110);
    letterSize(120);
    await waitFor(() => expect(update).toHaveBeenCalled());
    await act(async () => failFirst(new Error('disk')));

    expectLetterSize(120);
    await waitForStored(workId, values({}, { fontSize: 120 }));
    expectLetterSize(120);
    // The size waiting its turn was stored: no failure is left on screen.
    await waitFor(() =>
      expect(screen.queryByText(FEEDBACK_LABELS.readerSettingsFailed)).not.toBeInTheDocument(),
    );
  });

  it('keeps two different controls changed back-to-back, on screen and stored', async () => {
    const workId = await createWork();
    render(<ReaderSettingsForm {...formProps(workId, ['visual'])} />);

    fireEvent.click(radio('Rolagem'));
    fireEvent.click(radio('Largura'));
    expectChecked('Rolagem');
    expectChecked('Largura');

    await waitForStored(workId, values({ mode: 'longStrip', fit: 'width' }));
    await act(async () => {});
    expectChecked('Rolagem');
    expectChecked('Largura');
  });

  it('keeps its own change and shows another field written right after it elsewhere', async () => {
    const workId = await createWork();
    render(<ReaderSettingsForm {...formProps(workId, ['visual'])} />);

    fireEvent.click(radio('Largura'));
    await writeElsewhere(workId, { visual: { mode: 'longStrip' } });

    expectChecked('Rolagem');
    expectChecked('Largura');
    expect(await readerSettingsRepo.getForWork(workId)).toEqual(
      values({ mode: 'longStrip', fit: 'width' }),
    );
  });

  it('shows the same field written elsewhere right after its own change', async () => {
    const workId = await createWork();
    render(<ReaderSettingsForm {...formProps(workId, ['visual'])} />);

    fireEvent.click(radio('Rolagem'));
    await writeElsewhere(workId, { visual: { mode: 'single' } });

    expectChecked('Página única');
    expect((await readerSettingsRepo.getForWork(workId)).visual.mode).toBe('single');
  });

  it('is right when the live query skips the value in the middle', async () => {
    const workId = await createWork();
    const props = formProps(workId, ['visual']);
    const result = render(<ReaderSettingsForm {...props} />);

    fireEvent.click(radio('Rolagem'));
    await writeElsewhere(workId, { visual: { mode: 'single' } });
    // Only the last value arrives: it was never "longStrip" for the caller.
    await syncValue(result, props);

    expectChecked('Página única');
    expectChecked('Rolagem', false);
  });

  it('follows a value written by another tab after its own save', async () => {
    const workId = await createWork();
    const props = formProps(workId, ['visual']);
    const result = render(<ReaderSettingsForm {...props} />);

    fireEvent.click(radio('OLED'));
    await waitForStored(workId, values({ background: 'oled' }));
    await act(async () => {});
    await readerSettingsRepo.save(workId, values({ background: 'white' }));
    await syncValue(result, props);

    expectChecked('Branco');
  });

  it('goes back to what is stored, not to the first value, when a later save fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const workId = await createWork();
    render(<ReaderSettingsForm {...formProps(workId, ['visual'])} />);
    fireEvent.click(radio('OLED'));
    await waitForStored(workId, values({ background: 'oled' }));
    await act(async () => {});

    vi.spyOn(readerSettingsRepo, 'updateFields').mockRejectedValueOnce(new Error('disk'));
    fireEvent.click(radio('Branco'));
    await screen.findByText(FEEDBACK_LABELS.readerSettingsFailed);

    await waitFor(() => expectChecked('OLED'));
  });

  it('drops the changes on the way when the work is another', async () => {
    const first = await createWork();
    const second = await createWork();
    const props = formProps(first, ['visual']);
    const result = render(<ReaderSettingsForm {...props} />);

    fireEvent.click(radio('Rolagem'));
    result.rerender(<ReaderSettingsForm {...props} workId={second} value={values()} />);
    expectChecked('Página única');

    await waitForStored(first, values({ mode: 'longStrip' }));
    await act(async () => {});
    expectChecked('Página única');
    expect(await readerSettingsRepo.getByWork(second)).toBeUndefined();
  });

  it('selects nothing on the bar until the app settings are read', async () => {
    const workId = await createWork();
    render(<ReaderSettingsForm {...formProps(workId, ['visual'])} />);

    expect(checkedIn('Barra de progresso')).toBeNull();
    await waitFor(() => expect(checkedIn('Barra de progresso')).toBe('Base'));
  });

  it('shows the position of the app without a choice, and choosing it makes it a choice', async () => {
    await appSettingsRepo.createIfMissing({ ...DEFAULT_APP_SETTINGS, progressBar: 'left' });
    const workId = await createWork();
    render(<ReaderSettingsForm {...formProps(workId, ['visual'])} />);
    await waitFor(() => expect(checkedIn('Barra de progresso')).toBe('Esquerda'));

    fireEvent.click(radio('Esquerda'));

    await waitForStored(workId, values({ progressBar: 'left' }));
    // Only the work changed.
    expect((await appSettingsRepo.get())?.progressBar).toBe('left');
    expect(await db.appSettings.count()).toBe(1);
  });

  it('names the position beside the title, and shows a choice of the work before the app', async () => {
    const workId = await createWork();
    const props = formProps(workId, ['visual'], values({ progressBar: 'hidden' }));
    render(<ReaderSettingsForm {...props} />);

    expect(checkedIn('Barra de progresso')).toBe('Oculta');
    expect(screen.getByText('Oculta')).toBeInTheDocument();
  });

  it('moves selection with arrow keys, Home and End in radio groups and saves each change', async () => {
    const workId = await createWork();
    render(<ReaderSettingsForm {...formProps(workId, ['visual'])} />);

    radio('Automática').focus();
    fireEvent.keyDown(radio('Automática'), { key: 'ArrowDown' });
    expect(radio('Para a esquerda')).toHaveFocus();
    await waitForStored(workId, values({ direction: 'rtl' }));
    expectChecked('Para a esquerda');

    fireEvent.keyDown(radio('Para a esquerda'), { key: 'End' });
    expect(radio('Para a direita')).toHaveFocus();
    await waitForStored(workId, values({ direction: 'ltr' }));

    fireEvent.keyDown(radio('Para a direita'), { key: 'ArrowRight' });
    expect(radio('Automática')).toHaveFocus();
    await waitForStored(workId, DEFAULT_VALUES);

    radio('Padrão').focus();
    fireEvent.keyDown(radio('Padrão'), { key: 'Home' });
    expect(radio('Padrão')).toHaveFocus();
    fireEvent.keyDown(radio('Padrão'), { key: 'ArrowRight' });
    expect(radio('OLED')).toHaveFocus();
    await waitForStored(workId, values({ background: 'oled' }));
  });
});

/** The name of a group, from `aria-label` or from the element that labels it. */
function accessibleName(element: HTMLElement): string | null | undefined {
  const labelledBy = element.getAttribute('aria-labelledby');
  return labelledBy
    ? document.getElementById(labelledBy)?.textContent
    : element.getAttribute('aria-label');
}
