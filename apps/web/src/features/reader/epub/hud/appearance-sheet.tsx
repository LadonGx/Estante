import { useMemo } from 'react';
import type { ReactElement } from 'react';
import { DEFAULT_READER_SETTINGS } from '@estante/shared';
import { EPUB_LABELS } from '../../../../constants/labels';
import type { ReaderSession, ReaderSettingsValues } from '../../../../data/repos';
import { ReaderSettingsForm } from '../../settings-panel/reader-settings-form';
import hostStyles from '../../settings-panel/settings-host.module.css';
import { ReaderSheet } from '../../visual/hud/reader-sheet';

export interface AppearanceSheetProps {
  session: ReaderSession;
  isDesktop: boolean;
  onClose: () => void;
}

export function AppearanceSheet({
  session,
  isDesktop,
  onClose,
}: AppearanceSheetProps): ReactElement {
  const value = useMemo<ReaderSettingsValues>(
    () =>
      session.readerSettings
        ? {
            visual: session.readerSettings.visual,
            text: session.readerSettings.text,
          }
        : {
            visual: { ...DEFAULT_READER_SETTINGS.visual },
            text: { ...DEFAULT_READER_SETTINGS.text },
          },
    [session.readerSettings],
  );

  return (
    <ReaderSheet title={EPUB_LABELS.appearance} isDesktop={isDesktop} onClose={onClose}>
      <div className={hostStyles.readerSheet}>
        <ReaderSettingsForm
          workId={session.work.id}
          sections={['text']}
          value={value}
          onDone={onClose}
        />
      </div>
    </ReaderSheet>
  );
}
