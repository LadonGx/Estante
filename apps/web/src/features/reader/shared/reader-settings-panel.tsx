import type { ReactElement } from 'react';
import type { ReaderLayout } from '../../../app/use-media-query';
import { READER_CONTROLS_LABELS } from '../../../constants/labels';
import type { ReaderSettingsValues } from '../../../data/repos';
import { Sheet } from '../../../ui';
import {
  ReaderSettingsFields,
  type ReaderSettingsFormProps,
  type ReaderSettingsSection,
} from '../settings-panel/reader-settings-form';
import hostStyles from '../settings-panel/settings-host.module.css';
import { useSliderWriter } from '../settings-panel/use-slider-writer';
import { ReaderDrawer } from './reader-drawer';

export interface ReaderSettingsPanelProps {
  open: boolean;
  layout: ReaderLayout;
  workId: string;
  sections: ReaderSettingsSection[];
  value: ReaderSettingsValues;
  zoom?: ReaderSettingsFormProps['zoom'];
  onDraft?: ReaderSettingsFormProps['onDraft'];
  onTextDraft?: ReaderSettingsFormProps['onTextDraft'];
  /** "Aparência" in the EPUB. */
  title?: string;
  stageWidth?: ReaderSettingsFormProps['stageWidth'];
  onClose: () => void;
}

export function ReaderSettingsPanel({
  open,
  layout,
  workId,
  sections,
  value,
  zoom,
  onDraft,
  onTextDraft,
  title = READER_CONTROLS_LABELS.settingsTitle,
  stageWidth,
  onClose,
}: ReaderSettingsPanelProps): ReactElement | null {
  // Lives here, and not in the form: it keeps the draft of a slider after the panel closes.
  const writer = useSliderWriter(workId, value, onDraft, onTextDraft);
  const subtitle = READER_CONTROLS_LABELS.settingsSubtitle;

  if (layout === 'desktop') {
    if (!open) return null;
    return (
      <ReaderDrawer title={title} subtitle={subtitle} onClose={onClose}>
        <div className={hostStyles.drawer}>
          <ReaderSettingsFields
            workId={workId}
            sections={sections}
            value={value}
            zoom={zoom}
            stageWidth={stageWidth}
            writer={writer}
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
        <ReaderSettingsFields
          workId={workId}
          sections={sections}
          value={value}
          zoom={zoom}
          stageWidth={stageWidth}
          writer={writer}
          onDone={onClose}
          hint={false}
        />
      </div>
    </Sheet>
  );
}
