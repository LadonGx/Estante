/** The controls of the EPUB reader, put together from the pieces the three readers share. */
import { useMemo } from 'react';
import type { ReactElement } from 'react';
import { DEFAULT_READER_SETTINGS, type ProgressBarPosition } from '@estante/shared';
import { workPath } from '../../../../app/routes';
import type { ReaderLayout } from '../../../../app/use-media-query';
import { EPUB_READER_SHORTCUTS, READER_CONTROLS_LABELS } from '../../../../constants/labels';
import type { ReaderSession, ReaderSettingsValues } from '../../../../data/repos';
import { toggleDocumentFullscreen, useIsFullscreen } from '../../shared/fullscreen';
import { ReaderProgressBar } from '../../shared/progress-bar';
import { ReaderChaptersPanel } from '../../shared/reader-chapters-panel';
import { ReaderContentsPanel } from '../../shared/reader-contents-panel';
import { ReaderControlsFrame } from '../../shared/reader-controls-frame';
import { ReaderSettingsPanel } from '../../shared/reader-settings-panel';
import { ReaderShortcutsDialog } from '../../shared/reader-shortcuts-dialog';
import { ReaderToolRail, type ReaderControlsPanel } from '../../shared/reader-tool-rail';
import {
  ReaderTopBar,
  ReaderTopButton,
  ReaderTopStepper,
  ReaderTopText,
} from '../../shared/reader-top-bar';
import { readerLabelInsets } from '../../shared/use-reader-frame';
import type { BookContents } from '../contents';

export interface EpubControlsProps {
  session: ReaderSession;
  layout: ReaderLayout;
  /** `null` while it is not known. */
  barPosition: ProgressBarPosition | null;
  railSide: 'left' | 'right';
  visible: boolean;
  /** Tokens for the controls when the app theme would not show them over the page. */
  controlsTheme?: 'matte';
  panel: ReaderControlsPanel;
  contents: BookContents;
  /** Index of the current entry in `contents.entries`; -1 before the first one. */
  entryIndex: number;
  /** `null` without progress information. */
  fraction: number | null;
  direction: 'ltr' | 'rtl';
  isFixedLayout: boolean;
  onShowControls(): void;
  onTogglePanel(panel: Exclude<ReaderControlsPanel, 'none'>): void;
  onClosePanel(): void;
  onStepEntry(step: 1 | -1): void;
  onSelectEntry(id: string): void;
  /** The arrows of a standing phone: the side of the page, as the keys and the taps. */
  onTurn(side: 'left' | 'right'): void;
  onJump(fraction: number, by: 'pointer' | 'key'): void;
  onTextDraft(patch: Partial<ReaderSettingsValues['text']> | null): void;
}

export function EpubControls({
  session,
  layout,
  barPosition,
  railSide,
  visible,
  controlsTheme,
  panel,
  contents,
  entryIndex,
  fraction,
  direction,
  isFixedLayout,
  onShowControls,
  onTogglePanel,
  onClosePanel,
  onStepEntry,
  onSelectEntry,
  onTurn,
  onJump,
  onTextDraft,
}: EpubControlsProps): ReactElement {
  const isFullscreen = useIsFullscreen();
  const multipleFiles = session.files.length >= 2;
  const { entries, nodes } = contents;
  const entry = entries[entryIndex] ?? null;
  const percent = fraction === null ? null : Math.round(fraction * 100);
  const percentText = percent === null ? null : READER_CONTROLS_LABELS.bookPercent(percent);

  const settingsValue = useMemo<ReaderSettingsValues>(
    () =>
      session.readerSettings
        ? { visual: session.readerSettings.visual, text: session.readerSettings.text }
        : {
            visual: { ...DEFAULT_READER_SETTINGS.visual },
            text: { ...DEFAULT_READER_SETTINGS.text },
          },
    [session.readerSettings],
  );

  const shortcuts = EPUB_READER_SHORTCUTS.filter(
    ({ action }) =>
      (action !== 'contents' || entries.length > 0) &&
      (action !== 'files' || multipleFiles) &&
      (action !== 'appearance' || !isFixedLayout),
  );

  const phoneStep = (side: 'left' | 'right') => ({
    label:
      (side === 'left') === (direction === 'ltr')
        ? READER_CONTROLS_LABELS.previousPage
        : READER_CONTROLS_LABELS.nextPage,
    onPress: () => onTurn(side),
  });

  let trailing: ReactElement | null = null;
  if (entries.length > 0) {
    trailing = (
      <ReaderTopStepper
        layout={layout}
        previous={{
          label: READER_CONTROLS_LABELS.previousEntry,
          disabled: entryIndex <= 0,
          onPress: () => onStepEntry(-1),
        }}
        next={{
          label: READER_CONTROLS_LABELS.nextEntry,
          disabled: entryIndex >= entries.length - 1,
          onPress: () => onStepEntry(1),
        }}
      >
        <ReaderTopButton
          name={READER_CONTROLS_LABELS.openContents(
            entry === null ? null : { position: entryIndex + 1, title: entry.label },
            entries.length,
          )}
          expanded={panel === 'contents'}
          onPress={() => onTogglePanel('contents')}
          main={entry === null ? undefined : READER_CONTROLS_LABELS.entryLabel(entryIndex + 1)}
          suffix={READER_CONTROLS_LABELS.entryTotal(entries.length)}
        />
      </ReaderTopStepper>
    );
  } else if (percentText !== null) {
    trailing = <ReaderTopText>{percentText}</ReaderTopText>;
  }

  return (
    <>
      {/* `display: contents`: only the tokens change, not the layout. The color is set again, or
          the controls would inherit the one of the app theme. */}
      <div data-theme={controlsTheme} style={{ display: 'contents', color: 'var(--text)' }}>
        <ReaderControlsFrame
          visible={visible}
          bar={
            barPosition !== null && fraction !== null ? (
              <ReaderProgressBar
                kind="continuous"
                position={barPosition}
                direction={direction}
                fraction={fraction}
                controlsVisible={visible}
                labelInsets={readerLabelInsets(layout)}
                keysOffInDrag
                onJump={onJump}
                onShowControls={onShowControls}
              />
            ) : null
          }
        >
          <ReaderTopBar
            workHref={workPath(session.work.id)}
            workTitle={session.work.title}
            layout={layout}
            barPosition={barPosition}
            trailing={trailing}
          />

          {barPosition !== null ? (
            <ReaderToolRail
              layout={layout}
              railSide={railSide}
              barPosition={barPosition}
              contents={entries.length > 0}
              files={multipleFiles ? READER_CONTROLS_LABELS.files : null}
              settings={isFixedLayout ? null : 'appearance'}
              phoneSteps={{ previous: phoneStep('left'), next: phoneStep('right') }}
              activePanel={panel}
              onTogglePanel={onTogglePanel}
              isFullscreen={isFullscreen}
              canFullscreen={Boolean(document.fullscreenEnabled)}
              onToggleFullscreen={toggleDocumentFullscreen}
            />
          ) : null}
        </ReaderControlsFrame>
      </div>

      {entries.length > 0 ? (
        <ReaderContentsPanel
          open={panel === 'contents'}
          layout={layout}
          workTitle={session.work.title}
          nodes={nodes}
          currentId={entry?.id ?? null}
          onSelect={onSelectEntry}
          onClose={onClosePanel}
        />
      ) : null}

      {multipleFiles ? (
        <ReaderChaptersPanel
          open={panel === 'files'}
          layout={layout}
          noun="chapters"
          title={READER_CONTROLS_LABELS.files}
          workTitle={session.work.title}
          files={session.files}
          currentFileId={session.file.id}
          progress={session.progress}
          currentProgressText={percentText ?? ''}
          onClose={onClosePanel}
        />
      ) : null}

      {!isFixedLayout ? (
        <ReaderSettingsPanel
          open={panel === 'settings'}
          layout={layout}
          workId={session.work.id}
          title={READER_CONTROLS_LABELS.appearance}
          sections={['text']}
          value={settingsValue}
          onTextDraft={onTextDraft}
          onClose={onClosePanel}
        />
      ) : null}

      <ReaderShortcutsDialog
        open={panel === 'shortcuts'}
        items={shortcuts}
        onClose={onClosePanel}
      />
    </>
  );
}
