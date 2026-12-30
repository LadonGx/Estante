import { useState } from 'react';
import type { ReactElement } from 'react';
import { cleanup, fireEvent, render as renderBare, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { defaultWorkFields, newId, type Work, type WorkFile } from '@estante/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { workPath } from '../../../../app/routes';
import { EPUB_READER_SHORTCUTS, READER_CONTROLS_LABELS } from '../../../../constants/labels';
import type { ReaderSession } from '../../../../data/repos';
import { ToastProvider } from '../../../../ui';
import type { ReaderControlsPanel } from '../../shared/reader-tool-rail';
import { buildContents, NO_CONTENTS, type BookContents } from '../contents';
import { EpubControls, type EpubControlsProps } from './epub-controls';

const NOW = '2026-01-01T12:00:00.000Z';
const HASH = '0'.repeat(64);
const RECORD = { createdAt: NOW, updatedAt: NOW, deletedAt: null, ownerId: null };

function makeSession(fileCount = 2): ReaderSession {
  const work: Work = {
    ...RECORD,
    id: newId(),
    title: 'Caderno do Farol',
    sortTitle: 'caderno do farol',
    seriesKey: null,
    kind: 'book',
    authors: [],
    description: null,
    genres: [],
    year: null,
    coverKey: null,
    lastReadAt: null,
    hiddenFromHistoryAt: null,
    source: { type: 'local' },
    ...defaultWorkFields(),
  };
  const files: WorkFile[] = Array.from({ length: fileCount }, (_, index) => ({
    ...RECORD,
    id: newId(),
    workId: work.id,
    fileName: `caderno-${index + 1}.epub`,
    format: 'epub',
    originalFormat: 'epub',
    sizeBytes: 2048,
    sourceSha256: HASH,
    sha256: HASH,
    storageKey: `blob-${index}`,
    coverKey: null,
    label: `Vol. ${index + 1}`,
    title: null,
    number: index + 1,
    volume: index + 1,
    sortIndex: index,
    pageCount: null,
    importedAt: NOW,
  }));
  return { work, files, file: files[0]!, progress: [], readerSettings: null };
}

const TOC = [
  { label: 'A chegada', href: 'a.xhtml' },
  { label: 'O mapa', href: 'b.xhtml' },
];

const CONTENTS: BookContents = buildContents(
  TOC,
  { sections: [{}, {}], resolveHref: (href) => ({ index: href === 'a.xhtml' ? 0 : 1 }) },
  [0, 0.5, 1],
);

const ACTIONS = {
  onShowControls: vi.fn(),
  onTogglePanel: vi.fn(),
  onClosePanel: vi.fn(),
  onStepEntry: vi.fn(),
  onSelectEntry: vi.fn(),
  onTurn: vi.fn(),
  onJump: vi.fn(),
  onTextDraft: vi.fn(),
};

function props(overrides: Partial<EpubControlsProps> = {}): EpubControlsProps {
  return {
    session: makeSession(),
    layout: 'desktop',
    barPosition: 'bottom',
    railSide: 'right',
    visible: true,
    panel: 'none',
    contents: CONTENTS,
    entryIndex: 0,
    fraction: 0.42,
    direction: 'ltr',
    isFixedLayout: false,
    ...ACTIONS,
    ...overrides,
  };
}

const wrapped = (element: ReactElement): ReactElement => <MemoryRouter>{element}</MemoryRouter>;
const render = (element: ReactElement) => renderBare(wrapped(element), { wrapper: ToastProvider });

const originalShowModal = HTMLDialogElement.prototype.showModal;
const originalClose = HTMLDialogElement.prototype.close;

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.removeAttribute('open');
  };
});

function setFullscreenEnabled(value: boolean): void {
  Object.defineProperty(document, 'fullscreenEnabled', { configurable: true, value });
}

afterEach(() => {
  // Before the dialog methods go back: closing an open one needs them.
  cleanup();
  vi.clearAllMocks();
  Reflect.deleteProperty(document, 'fullscreenEnabled');
  HTMLDialogElement.prototype.showModal = originalShowModal;
  HTMLDialogElement.prototype.close = originalClose;
});

const toolNames = () =>
  within(screen.getByRole('toolbar', { name: READER_CONTROLS_LABELS.tools }))
    .getAllByRole('button')
    .map((button) => button.getAttribute('aria-label'));

const {
  contents: SUMARIO,
  files: ARQUIVOS,
  appearance: APARENCIA,
  fullscreen: TELA_CHEIA,
  shortcuts: ATALHOS,
} = READER_CONTROLS_LABELS;

describe('the tools', () => {
  it('has contents, files, appearance, full screen and shortcuts on the rail', () => {
    setFullscreenEnabled(true);
    render(<EpubControls {...props()} />);

    expect(toolNames()).toEqual([SUMARIO, ARQUIVOS, APARENCIA, TELA_CHEIA, ATALHOS]);
  });

  it('links the back pill to the work', () => {
    const session = makeSession();
    render(<EpubControls {...props({ session })} />);

    expect(
      screen.getByRole('link', { name: new RegExp(READER_CONTROLS_LABELS.backToWork) }),
    ).toHaveAttribute('href', workPath(session.work.id));
  });

  it('on a standing phone puts the page arrows at the ends of the row, without shortcuts', () => {
    setFullscreenEnabled(true);
    render(<EpubControls {...props({ layout: 'phone' })} />);

    expect(toolNames()).toEqual([
      READER_CONTROLS_LABELS.previousPage,
      SUMARIO,
      ARQUIVOS,
      APARENCIA,
      TELA_CHEIA,
      READER_CONTROLS_LABELS.nextPage,
    ]);
    fireEvent.click(screen.getByRole('button', { name: READER_CONTROLS_LABELS.nextPage }));
    expect(ACTIONS.onTurn).toHaveBeenCalledWith('right');
    // No arrows around the position on the top.
    expect(
      screen.queryByRole('button', { name: READER_CONTROLS_LABELS.nextEntry }),
    ).not.toBeInTheDocument();
  });

  it('turns the arrows of the phone with a right-to-left book', () => {
    render(<EpubControls {...props({ layout: 'phone', direction: 'rtl' })} />);

    fireEvent.click(screen.getByRole('button', { name: READER_CONTROLS_LABELS.nextPage }));

    expect(ACTIONS.onTurn).toHaveBeenCalledWith('left');
  });

  it('has no Arquivos for a work of one file, even if asked to show the list', () => {
    render(<EpubControls {...props({ session: makeSession(1), panel: 'files' })} />);

    expect(screen.queryByRole('button', { name: ARQUIVOS })).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('has no Aparência for a fixed layout, and no contents button without contents', () => {
    render(
      <EpubControls
        {...props({
          isFixedLayout: true,
          contents: NO_CONTENTS,
          entryIndex: -1,
          panel: 'settings',
        })}
      />,
    );

    expect(screen.queryByRole('button', { name: APARENCIA })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: SUMARIO })).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('has no full screen tool where the browser has no full screen', () => {
    setFullscreenEnabled(false);
    render(<EpubControls {...props()} />);

    expect(screen.queryByRole('button', { name: TELA_CHEIA })).not.toBeInTheDocument();
  });

  it('shows only the percentage on the top without contents, and nothing without progress', () => {
    const { rerender } = render(
      <EpubControls {...props({ contents: NO_CONTENTS, barPosition: 'hidden' })} />,
    );
    expect(screen.getByText('42%')).toBeInTheDocument();

    rerender(
      wrapped(
        <EpubControls
          {...props({ contents: NO_CONTENTS, barPosition: 'hidden', fraction: null })}
        />,
      ),
    );
    expect(screen.queryByText(/%$/)).not.toBeInTheDocument();
  });
});

function Controlled(overrides: Partial<EpubControlsProps>): ReactElement {
  const [panel, setPanel] = useState<ReaderControlsPanel>('none');
  return (
    <EpubControls
      {...props(overrides)}
      panel={panel}
      onTogglePanel={(target) => setPanel((current) => (current === target ? 'none' : target))}
      onClosePanel={() => setPanel('none')}
    />
  );
}

describe('the panels', () => {
  it.each([
    [SUMARIO, SUMARIO],
    [ARQUIVOS, ARQUIVOS],
    [APARENCIA, APARENCIA],
  ])('%s opens in the drawer of the desktop and gives the focus back', (tool, title) => {
    render(<Controlled />);
    const trigger = screen.getByRole('button', { name: tool });
    trigger.focus();

    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    const drawer = screen.getByRole('dialog', { name: title });
    expect(drawer).toHaveAttribute('aria-modal', 'false');
    expect(drawer).toContainElement(document.activeElement as HTMLElement);

    fireEvent.click(trigger);
    expect(screen.queryByRole('dialog', { name: title })).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it('keeps an open panel usable while the controls are hidden', () => {
    render(<EpubControls {...props({ visible: false, panel: 'contents' })} />);

    const controls = screen.getByTestId('reader-controls');
    expect(controls).toHaveAttribute('inert');
    expect(controls).toHaveAttribute('aria-hidden', 'true');
    const drawer = screen.getByRole('dialog', { name: SUMARIO });
    expect(controls).not.toContainElement(drawer);
    fireEvent.click(within(drawer).getByRole('button', { name: /^O mapa/ }));
    expect(ACTIONS.onSelectEntry).toHaveBeenCalledWith(CONTENTS.entries[1]!.id);
    expect(ACTIONS.onClosePanel).toHaveBeenCalled();
  });

  it('offers only the text settings in Aparência, with the subtitle of the work', () => {
    render(<EpubControls {...props({ panel: 'settings' })} />);

    const drawer = screen.getByRole('dialog', { name: APARENCIA });
    expect(within(drawer).getByText(READER_CONTROLS_LABELS.settingsSubtitle)).toBeInTheDocument();
    expect(within(drawer).getByRole('radiogroup', { name: 'Tema da página' })).toBeInTheDocument();
    expect(within(drawer).getByRole('slider', { name: 'Tamanho da letra' })).toBeInTheDocument();
    expect(within(drawer).queryByRole('radiogroup', { name: 'Modo de leitura' })).toBeNull();
    expect(within(drawer).queryByRole('radiogroup', { name: 'Fundo do leitor' })).toBeNull();
  });

  it('lists the keys of this reader, without those of what the book does not have', () => {
    const { rerender } = render(<EpubControls {...props({ panel: 'shortcuts' })} />);
    const list = () => screen.getByRole('dialog', { name: /Atalhos/ });
    for (const { description } of EPUB_READER_SHORTCUTS) {
      expect(within(list()).getByText(description, { selector: 'dd' })).toBeInTheDocument();
    }

    rerender(
      wrapped(
        <EpubControls
          {...props({
            panel: 'shortcuts',
            session: makeSession(1),
            contents: NO_CONTENTS,
            isFixedLayout: true,
          })}
        />,
      ),
    );
    for (const description of [SUMARIO, ARQUIVOS, APARENCIA]) {
      expect(within(list()).queryByText(description, { selector: 'dd' })).not.toBeInTheDocument();
    }
  });
});
