import type { ReactElement } from 'react';
import type { ReaderLayout } from '../../../app/use-media-query';
import { READER_CONTROLS_LABELS } from '../../../constants/labels';
import type { ReaderSettingsValues } from '../../../data/repos';
import { Sheet } from '../../../ui';
import {
  ReaderSettingsForm,
  type ReaderSettingsSection,
} from '../settings-panel/reader-settings-form';
import hostStyles from '../settings-panel/settings-host.module.css';
import { ReaderDrawer } from './reader-drawer';

export interface ReaderSettingsPanelProps {
  open: boolean;
  layout: ReaderLayout;
  workId: string;
  sections: ReaderSettingsSection[];
  value: ReaderSettingsValues;
  onClose: () => void;
}

export function ReaderSettingsPanel({
  open,
  layout,
  workId,
  sections,
  value,
  onClose,
}: ReaderSettingsPanelProps): ReactElement | null {
  const title = READER_CONTROLS_LABELS.settingsTitle;
  const subtitle = READER_CONTROLS_LABELS.settingsSubtitle;

  if (layout === 'desktop') {
    if (!open) return null;
    return (
      <ReaderDrawer title={title} subtitle={subtitle} onClose={onClose}>
        <div className={hostStyles.drawer}>
          <ReaderSettingsForm
            workId={workId}
            sections={sections}
            value={value}
            onDone={onClose}
            hint={false}
          />
        </div>
      </ReaderDrawer>
    );
  }

  return (
    <Sheet open={open} onClose={onClose} title={title} subtitle={subtitle} backdrop="light">
      <div className={hostStyles.sheet}>
        <ReaderSettingsForm
          workId={workId}
          sections={sections}
          value={value}
          onDone={onClose}
          hint={false}
        />
      </div>
    </Sheet>
  );
}
