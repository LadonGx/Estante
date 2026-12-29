import { useMemo } from 'react';
import type { ReactElement } from 'react';
import { DEFAULT_READER_SETTINGS } from '@estante/shared';
import { READER_LABELS } from '../../../../constants/labels';
import type { ReaderSession, ReaderSettingsValues } from '../../../../data/repos';
import { ReaderSettingsForm } from '../../settings-panel/reader-settings-form';
import hostStyles from '../../settings-panel/settings-host.module.css';
import { ReaderSheet } from './reader-sheet';

export interface SettingsSheetProps {
  session: ReaderSession;
  isDesktop: boolean;
  onClose: () => void;
}

export function SettingsSheet({ session, isDesktop, onClose }: SettingsSheetProps): ReactElement {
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
    <ReaderSheet title={READER_LABELS.settings} isDesktop={isDesktop} onClose={onClose}>
      <div className={hostStyles.readerSheet}>
        <ReaderSettingsForm
          workId={session.work.id}
          sections={['visual']}
          value={value}
          onDone={onClose}
        />
      </div>
    </ReaderSheet>
  );
}
