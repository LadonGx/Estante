import { useId } from 'react';
import type { ReactElement } from 'react';
import type { AppSettings } from '@estante/shared';
import { COMIC_KIND_LABELS, FEEDBACK_LABELS } from '../../constants/labels';
import { initAppSettings } from '../../data/app-settings-init';
import { appSettingsRepo } from '../../data/repos/app-settings-repo';
import { useToast, type ToastContextValue } from '../../ui';
import { quotaErrorDescription } from '../settings/settings-feedback';
import styles from './comic-kind-picker.module.css';

export type ComicKind = AppSettings['defaultComicKind'];

const COMIC_KINDS: readonly ComicKind[] = ['comic', 'manga'];
const TOAST_KEY = 'settings:comic-kind';

let latestSave = 0;

/** As in `settings-feedback.ts`: only the latest save reports, and a failure can be retried. */
function saveDefaultComicKind(defaultComicKind: ComicKind, toast: ToastContextValue): void {
  const seq = ++latestSave;

  void initAppSettings()
    .then(() => appSettingsRepo.update({ defaultComicKind }))
    .then(() => {
      if (seq !== latestSave) return;
      toast.dismiss(TOAST_KEY);
    })
    .catch((error: unknown) => {
      if (seq !== latestSave) return;
      toast.show({
        key: TOAST_KEY,
        tone: 'error',
        message: FEEDBACK_LABELS.comicKindFailed,
        description: quotaErrorDescription(error),
        action: {
          label: FEEDBACK_LABELS.retry,
          onClick: () => {
            saveDefaultComicKind(defaultComicKind, toast);
          },
        },
      });
    });
}

export interface ComicKindPickerProps {
  /** The owner keeps the choice, so it counts even while the save is running or failed. */
  value: ComicKind;
  onChange: (kind: ComicKind) => void;
}

/** "Quadrinhos sem tipo definido entram como HQ | Mangá", saved in `AppSettings`. */
export function ComicKindPicker({ value, onChange }: ComicKindPickerProps): ReactElement {
  const toast = useToast();
  const labelId = useId();
  const name = useId();

  return (
    <div role="radiogroup" aria-labelledby={labelId} className={styles.picker}>
      <span id={labelId} className={styles.label}>
        {COMIC_KIND_LABELS.label}
      </span>
      <span className={styles.options}>
        {COMIC_KINDS.map((kind) => (
          <label key={kind} className={styles.option}>
            <input
              type="radio"
              className={styles.radio}
              name={name}
              value={kind}
              checked={value === kind}
              onChange={() => {
                onChange(kind);
                saveDefaultComicKind(kind, toast);
              }}
            />
            <span>{COMIC_KIND_LABELS[kind]}</span>
          </label>
        ))}
      </span>
    </div>
  );
}
