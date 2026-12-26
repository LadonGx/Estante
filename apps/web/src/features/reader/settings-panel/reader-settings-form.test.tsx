import {
  act,
  fireEvent,
  render as renderBare,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import type { ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_READER_SETTINGS, type WorkKind } from '@estante/shared';
import { FEEDBACK_LABELS } from '../../../constants/labels';
import { resetDbForTests } from '../../../data/db';
import { readerSettingsRepo, workRepo } from '../../../data/repos';
import type { ReaderSettingsValues } from '../../../data/repos';
import { workInput } from '../../../data/repos/test-fixtures';
import { ToastProvider } from '../../../ui';
import { ReaderSettingsForm, type ReaderSettingsSection } from './reader-settings-form';

/** The form tells a failed save through a toast. */
const render = (ui: ReactElement) => renderBare(ui, { wrapper: ToastProvider });

interface FormProps {
  workId: string;
  kind: WorkKind;
  sections: ReaderSettingsSection[];
  value: ReaderSettingsValues;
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

function customText(): ReaderSettingsValues['text'] {
  return {
    ...DEFAULT_READER_SETTINGS.text,
    theme: 'sepia',
    font: 'sans',
    fontSize: 140,
    columnWidthCh: 60,
  };
}

async function createWork(kind: WorkKind = 'manga'): Promise<string> {
  const work = await workRepo.create(workInput({ kind }));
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

beforeEach(async () => {
  await resetDbForTests();
});

describe('ReaderSettingsForm', () => {
  it('tells a failed save, keeps the saved value and saves it on "Tentar de novo"', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const workId = await createWork('comic');
    const save = vi
      .spyOn(readerSettingsRepo, 'save')
      .mockRejectedValueOnce(new DOMException('full', 'QuotaExceededError'));
    render(
      <ReaderSettingsForm
        workId={workId}
        kind="comic"
        sections={['visual']}
        value={DEFAULT_VALUES}
      />,
    );

    fireEvent.click(screen.getByRole('radio', { name: 'Rolagem contínua' }));

    const retry = await screen.findByRole('button', { name: FEEDBACK_LABELS.retry });
    expect(screen.getByText(FEEDBACK_LABELS.noSpace)).toBeInTheDocument();
    // The control goes back right after the toast: not necessarily in the same tick.
    await waitFor(() =>
      expect(screen.getByRole('radio', { name: 'Rolagem contínua' })).toHaveAttribute(
        'aria-checked',
        'false',
      ),
    );
    fireEvent.click(retry);

    await waitForStored(workId, {
      ...DEFAULT_VALUES,
      visual: { ...DEFAULT_VALUES.visual, mode: 'longStrip' },
    });
    expect(save).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('button', { name: FEEDBACK_LABELS.retry })).not.toBeInTheDocument();
    save.mockRestore();
  });

  it('shows the shared header hint and saves the full object from every visual control', async () => {
    const workId = await createWork('comic');
    const text = customText();
    const initial: ReaderSettingsValues = {
      visual: { ...DEFAULT_VALUES.visual },
      text,
    };
    const props: FormProps = {
      workId,
      kind: 'comic',
      sections: ['visual', 'text'],
      value: initial,
    };
    const result = render(<ReaderSettingsForm {...props} />);

    expect(screen.getByText('Salvo apenas para esta obra.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('radio', { name: 'Rolagem contínua' }));
    await waitForStored(workId, {
      visual: { ...DEFAULT_VALUES.visual, mode: 'longStrip' },
      text,
    });
    await syncValue(result, props);

    fireEvent.click(screen.getByRole('radio', { name: 'Direita → esquerda' }));
    await waitForStored(workId, {
      visual: { ...DEFAULT_VALUES.visual, mode: 'longStrip', direction: 'rtl' },
      text,
    });
    await syncValue(result, props);

    fireEvent.click(screen.getByRole('radio', { name: 'Preto OLED' }));
    await waitForStored(workId, {
      visual: { ...DEFAULT_VALUES.visual, mode: 'longStrip', direction: 'rtl', background: 'oled' },
      text,
    });
    await syncValue(result, props);

    fireEvent.click(screen.getByRole('radio', { name: 'Ajustar à largura' }));
    await waitForStored(workId, {
      visual: {
        ...DEFAULT_VALUES.visual,
        mode: 'longStrip',
        direction: 'rtl',
        background: 'oled',
        fit: 'width',
      },
      text,
    });
  });

  it('saves the full object from every text control and keeps the visual section unchanged', async () => {
    const workId = await createWork('book');
    const visual: ReaderSettingsValues['visual'] = {
      ...DEFAULT_VALUES.visual,
      mode: 'longStrip',
      direction: 'ltr',
      background: 'oled',
      fit: 'width',
    };
    const props: FormProps = {
      workId,
      kind: 'book',
      sections: ['text'],
      value: { visual, text: { ...DEFAULT_VALUES.text } },
    };
    const result = render(<ReaderSettingsForm {...props} />);

    fireEvent.click(screen.getByRole('radio', { name: 'Sépia' }));
    await waitForStored(workId, {
      visual,
      text: { ...DEFAULT_VALUES.text, theme: 'sepia' },
    });
    await syncValue(result, props);

    fireEvent.click(screen.getByRole('radio', { name: 'Sem serifa' }));
    await waitForStored(workId, {
      visual,
      text: { ...DEFAULT_VALUES.text, theme: 'sepia', font: 'sans' },
    });
    await syncValue(result, props);

    fireEvent.click(screen.getByRole('button', { name: 'Aumentar tamanho da fonte' }));
    await waitForStored(workId, {
      visual,
      text: { ...DEFAULT_VALUES.text, theme: 'sepia', font: 'sans', fontSize: 110 },
    });
    await syncValue(result, props);
    expect(screen.getByText('110')).toBeInTheDocument();

    fireEvent.change(screen.getByRole('slider', { name: 'Largura da coluna' }), {
      target: { value: '60' },
    });
    await waitForStored(workId, {
      visual,
      text: {
        ...DEFAULT_VALUES.text,
        theme: 'sepia',
        font: 'sans',
        fontSize: 110,
        columnWidthCh: 60,
      },
    });
    await syncValue(result, props);
    expect(screen.getByText('60 ch')).toBeInTheDocument();
  });

  it('labels Padrão do tipo with the kind default and maps it to null both ways', async () => {
    const workId = await createWork('manga');
    const props: FormProps = {
      workId,
      kind: 'manga',
      sections: ['visual'],
      value: { ...DEFAULT_VALUES, visual: { ...DEFAULT_VALUES.visual } },
    };
    const result = render(<ReaderSettingsForm {...props} />);

    const kindDefault = screen.getByRole('radio', { name: 'Padrão do tipo (RTL)' });
    expect(kindDefault).toHaveAttribute('aria-checked', 'true');

    fireEvent.click(screen.getByRole('radio', { name: 'Direita → esquerda' }));
    await waitForStored(workId, {
      ...DEFAULT_VALUES,
      visual: { ...DEFAULT_VALUES.visual, direction: 'rtl' },
    });
    await syncValue(result, props);

    expect(screen.getByRole('radio', { name: 'Direita → esquerda' })).toHaveAttribute(
      'aria-checked',
      'true',
    );

    fireEvent.click(screen.getByRole('radio', { name: 'Padrão do tipo (RTL)' }));
    await waitForStored(workId, DEFAULT_VALUES);
    await syncValue(result, props);

    expect(screen.getByRole('radio', { name: 'Padrão do tipo (RTL)' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    expect(await readerSettingsRepo.getForWork(workId)).toEqual(DEFAULT_VALUES);

    result.rerender(<ReaderSettingsForm {...props} kind="book" />);
    expect(screen.getByRole('radio', { name: 'Padrão do tipo (LTR)' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
  });

  it('renders only the sections passed by prop', async () => {
    const workId = await createWork('manga');
    const value = { ...CUSTOM_VALUES, visual: { ...CUSTOM_VALUES.visual } };
    const visualProps: FormProps = { workId, kind: 'manga', sections: ['visual'], value };
    const result = render(<ReaderSettingsForm {...visualProps} />);

    expect(screen.getByRole('heading', { name: 'Layout' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Exibição' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Texto' })).not.toBeInTheDocument();
    expect(screen.queryByRole('radiogroup', { name: 'Tema' })).not.toBeInTheDocument();
    expect(screen.queryByRole('radiogroup', { name: 'Fonte' })).not.toBeInTheDocument();
    expect(screen.queryByRole('slider', { name: 'Largura da coluna' })).not.toBeInTheDocument();

    result.rerender(<ReaderSettingsForm {...visualProps} sections={['text']} />);

    expect(screen.queryByRole('heading', { name: 'Layout' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Exibição' })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('radiogroup', { name: 'Direção de leitura' }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('radiogroup', { name: 'Fundo do leitor' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Texto' })).toBeInTheDocument();
    expect(screen.getByRole('radiogroup', { name: 'Tema' })).toBeInTheDocument();
    expect(screen.getByRole('radiogroup', { name: 'Fonte' })).toBeInTheDocument();
  });

  it('Restaurar padrões stores the defaults with direction null for both sections', async () => {
    const workId = await createWork('manga');
    await readerSettingsRepo.save(workId, CUSTOM_VALUES);
    const value = await readerSettingsRepo.getForWork(workId);
    const props: FormProps = { workId, kind: 'manga', sections: ['visual', 'text'], value };
    render(<ReaderSettingsForm {...props} />);

    fireEvent.click(screen.getByRole('button', { name: 'Restaurar padrões' }));

    await waitForStored(workId, {
      visual: { ...DEFAULT_READER_SETTINGS.visual },
      text: { ...DEFAULT_READER_SETTINGS.text },
    });
    const stored = await readerSettingsRepo.getForWork(workId);
    expect(stored).toEqual(DEFAULT_VALUES);
    expect(stored.visual.direction).toBeNull();
  });

  it('Restaurar padrões only resets the shown section', async () => {
    const workId = await createWork('book');
    await readerSettingsRepo.save(workId, CUSTOM_VALUES);
    const visualOnlyProps: FormProps = {
      workId,
      kind: 'book',
      sections: ['visual'],
      value: await readerSettingsRepo.getForWork(workId),
    };
    const result = render(<ReaderSettingsForm {...visualOnlyProps} />);

    fireEvent.click(screen.getByRole('button', { name: 'Restaurar padrões' }));
    await waitForStored(workId, {
      visual: { ...DEFAULT_READER_SETTINGS.visual },
      text: CUSTOM_VALUES.text,
    });
    // The live query brings the form's own save back before anything else changes.
    await syncValue(result, visualOnlyProps);

    await readerSettingsRepo.save(workId, CUSTOM_VALUES);
    const textOnlyValue = await readerSettingsRepo.getForWork(workId);
    result.rerender(
      <ReaderSettingsForm workId={workId} kind="book" sections={['text']} value={textOnlyValue} />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Restaurar padrões' }));
    await waitForStored(workId, {
      visual: CUSTOM_VALUES.visual,
      text: { ...DEFAULT_READER_SETTINGS.text },
    });
  });

  it('disables the font size stepper at the 50 and 300 bounds and steps by 10', async () => {
    const workId = await createWork('book');
    const props: FormProps = {
      workId,
      kind: 'book',
      sections: ['text'],
      value: {
        visual: { ...DEFAULT_VALUES.visual },
        text: { ...DEFAULT_VALUES.text, fontSize: 300 },
      },
    };
    const result = render(<ReaderSettingsForm {...props} />);

    const increase = screen.getByRole('button', { name: 'Aumentar tamanho da fonte' });
    const decrease = screen.getByRole('button', { name: 'Diminuir tamanho da fonte' });
    expect(increase).toBeDisabled();
    expect(decrease).toBeEnabled();
    expect(screen.getByText('300')).toBeInTheDocument();

    fireEvent.click(decrease);
    await waitForStored(workId, {
      visual: { ...DEFAULT_VALUES.visual },
      text: { ...DEFAULT_VALUES.text, fontSize: 290 },
    });
    await syncValue(result, props);
    expect(screen.getByText('290')).toBeInTheDocument();

    result.rerender(
      <ReaderSettingsForm
        {...props}
        value={{
          visual: { ...DEFAULT_VALUES.visual },
          text: { ...DEFAULT_VALUES.text, fontSize: 50 },
        }}
      />,
    );
    expect(screen.getByRole('button', { name: 'Diminuir tamanho da fonte' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Aumentar tamanho da fonte' })).toBeEnabled();

    fireEvent.click(screen.getByRole('button', { name: 'Aumentar tamanho da fonte' }));
    await waitForStored(workId, {
      visual: { ...DEFAULT_VALUES.visual },
      text: { ...DEFAULT_VALUES.text, fontSize: 60 },
    });
    await syncValue(result, props);
    expect(screen.getByText('60')).toBeInTheDocument();
  });

  it('applies two quick font size increases from the optimistic value', async () => {
    const workId = await createWork('book');
    const props: FormProps = {
      workId,
      kind: 'book',
      sections: ['text'],
      value: {
        visual: { ...DEFAULT_VALUES.visual },
        text: { ...DEFAULT_VALUES.text },
      },
    };
    render(<ReaderSettingsForm {...props} />);

    const increase = screen.getByRole('button', { name: 'Aumentar tamanho da fonte' });
    fireEvent.click(increase);
    fireEvent.click(increase);

    expect(screen.getByText('120')).toBeInTheDocument();
    await waitForStored(workId, {
      visual: { ...DEFAULT_VALUES.visual },
      text: { ...DEFAULT_VALUES.text, fontSize: 120 },
    });
  });

  it('ignores a late value from an earlier save until its own save comes back', async () => {
    const workId = await createWork('book');
    const props: FormProps = {
      workId,
      kind: 'book',
      sections: ['text'],
      value: { visual: { ...DEFAULT_VALUES.visual }, text: { ...DEFAULT_VALUES.text } },
    };
    const result = render(<ReaderSettingsForm {...props} />);
    const increase = screen.getByRole('button', { name: 'Aumentar tamanho da fonte' });

    fireEvent.click(increase);
    fireEvent.click(increase);
    // The live query of the first save (110) arrives after the second click (120).
    result.rerender(
      <ReaderSettingsForm
        {...props}
        value={{
          visual: { ...DEFAULT_VALUES.visual },
          text: { ...DEFAULT_VALUES.text, fontSize: 110 },
        }}
      />,
    );
    expect(screen.getByText('120')).toBeInTheDocument();

    fireEvent.click(increase);
    expect(screen.getByText('130')).toBeInTheDocument();
    await waitForStored(workId, {
      visual: { ...DEFAULT_VALUES.visual },
      text: { ...DEFAULT_VALUES.text, fontSize: 130 },
    });

    // Once the stored value catches up, the form follows the caller again.
    await syncValue(result, props);
    expect(screen.getByText('130')).toBeInTheDocument();
    result.rerender(
      <ReaderSettingsForm
        {...props}
        value={{
          visual: { ...DEFAULT_VALUES.visual },
          text: { ...DEFAULT_VALUES.text, fontSize: 90 },
        }}
      />,
    );
    expect(screen.getByText('90')).toBeInTheDocument();
  });

  it('keeps the newer choice when an older save fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const workId = await createWork('book');
    let failFirst!: (error: Error) => void;
    vi.spyOn(readerSettingsRepo, 'save').mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          failFirst = reject;
        }),
    );
    render(
      <ReaderSettingsForm workId={workId} kind="book" sections={['text']} value={DEFAULT_VALUES} />,
    );
    const increase = screen.getByRole('button', { name: 'Aumentar tamanho da fonte' });

    fireEvent.click(increase);
    fireEvent.click(increase);
    await act(async () => failFirst(new Error('disk')));

    expect(screen.getByText('120')).toBeInTheDocument();
    expect(screen.queryByText(FEEDBACK_LABELS.readerSettingsFailed)).not.toBeInTheDocument();
    // The next change builds on the newest choice, not on the stored value.
    fireEvent.click(increase);
    await waitForStored(workId, {
      visual: { ...DEFAULT_VALUES.visual },
      text: { ...DEFAULT_VALUES.text, fontSize: 130 },
    });
  });

  it('persists two different controls changed back-to-back', async () => {
    const workId = await createWork('manga');
    const text = customText();
    const props: FormProps = {
      workId,
      kind: 'manga',
      sections: ['visual', 'text'],
      value: {
        visual: { ...DEFAULT_VALUES.visual },
        text,
      },
    };
    render(<ReaderSettingsForm {...props} />);

    fireEvent.click(screen.getByRole('radio', { name: 'Rolagem contínua' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Ajustar à largura' }));

    await waitForStored(workId, {
      visual: { ...DEFAULT_VALUES.visual, mode: 'longStrip', fit: 'width' },
      text,
    });
  });

  it('moves selection with arrow keys, Home and End in radio groups and saves each change', async () => {
    const workId = await createWork('manga');
    const props: FormProps = {
      workId,
      kind: 'manga',
      sections: ['visual', 'text'],
      value: { ...DEFAULT_VALUES, visual: { ...DEFAULT_VALUES.visual } },
    };
    const result = render(<ReaderSettingsForm {...props} />);

    const directionGroup = screen.getByRole('radiogroup', { name: 'Direção de leitura' });
    const [kindDefault, rtl, ltr] = within(directionGroup).getAllByRole('radio');
    expect(kindDefault).toBeDefined();
    expect(rtl).toBeDefined();
    expect(ltr).toBeDefined();

    kindDefault!.focus();
    fireEvent.keyDown(kindDefault!, { key: 'ArrowDown' });
    expect(rtl).toHaveFocus();
    await waitForStored(workId, {
      ...DEFAULT_VALUES,
      visual: { ...DEFAULT_VALUES.visual, direction: 'rtl' },
    });
    await syncValue(result, props);
    expect(screen.getByRole('radio', { name: 'Direita → esquerda' })).toHaveAttribute(
      'aria-checked',
      'true',
    );

    const rtlRadio = screen.getByRole('radio', { name: 'Direita → esquerda' });
    rtlRadio.focus();
    fireEvent.keyDown(rtlRadio, { key: 'End' });
    expect(screen.getByRole('radio', { name: 'Esquerda → direita' })).toHaveFocus();
    await waitForStored(workId, {
      ...DEFAULT_VALUES,
      visual: { ...DEFAULT_VALUES.visual, direction: 'ltr' },
    });
    await syncValue(result, props);

    const ltrRadio = screen.getByRole('radio', { name: 'Esquerda → direita' });
    ltrRadio.focus();
    fireEvent.keyDown(ltrRadio, { key: 'ArrowRight' });
    expect(screen.getByRole('radio', { name: 'Padrão do tipo (RTL)' })).toHaveFocus();
    await waitForStored(workId, DEFAULT_VALUES);
    await syncValue(result, props);

    const backgroundGroup = screen.getByRole('radiogroup', { name: 'Fundo do leitor' });
    const [defaultBackground, oledBackground] = within(backgroundGroup).getAllByRole('radio');
    expect(defaultBackground).toBeDefined();
    expect(oledBackground).toBeDefined();
    defaultBackground!.focus();
    fireEvent.keyDown(defaultBackground!, { key: 'Home' });
    expect(defaultBackground).toHaveFocus();

    fireEvent.keyDown(defaultBackground!, { key: 'ArrowRight' });
    expect(oledBackground).toHaveFocus();
    await waitForStored(workId, {
      ...DEFAULT_VALUES,
      visual: { ...DEFAULT_VALUES.visual, background: 'oled' },
    });
  });
});
