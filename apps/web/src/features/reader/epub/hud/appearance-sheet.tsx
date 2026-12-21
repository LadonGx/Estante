import { useMemo } from 'react';
import type { ReactElement } from 'react';
import { DEFAULT_READER_SETTINGS } from '@estante/shared';
import { EPUB_LABELS, READER_LABELS } from '../../../../constants/labels';
import type { ReaderSession, ReaderSettingsValues } from '../../../../data/repos';
import { Button } from '../../../../ui';
import { ReaderSettingsForm } from '../../settings-panel/reader-settings-form';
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
    <ReaderSheet
      title={EPUB_LABELS.appearance}
      isDesktop={isDesktop}
      onClose={onClose}
      footer={
        <Button variant="primary" onClick={onClose}>
          {READER_LABELS.done}
        </Button>
      }
    >
      <ReaderSettingsForm
        workId={session.work.id}
        kind={session.work.kind}
        sections={['text']}
        value={value}
      />
    </ReaderSheet>
  );
}
