import type { ReactElement } from 'react';
import { Link } from 'react-router';
import type { Progress, WorkFile } from '@estante/shared';
import { readerPath } from '../../app/routes';
import { FILE_LIST_LABELS, POSITION_LABELS } from '../../constants/labels';
import { IconClose, IconInfo, Menu, ProgressBar, type MenuItem } from '../../ui';
import { useMenuTriggerFocus } from './use-menu-trigger-focus';
import { IconCheck, IconMoreVertical } from './work-icons';
import styles from './file-row.module.css';

export type FileRowVisualState =
  | { kind: 'completed' }
  | { kind: 'in-progress'; label: string; fraction: number }
  | { kind: 'not-started' };

/**
 * Three visual states of a file row (spec 16):
 * - completed: text in `--dim`, check icon with accessible name `Lido`;
 * - in progress (active progress row with a locator or `0 < fraction < 1`, not completed):
 *   `Pág. X de Y` (cbz 1-based, pdf) or `NN%` plus a progress bar;
 * - not started: visible text `Não lido`.
 */
export function getFileRowVisualState(progress: Progress | null): FileRowVisualState {
  if (progress === null) {
    return { kind: 'not-started' };
  }
  if (progress.completed) {
    return { kind: 'completed' };
  }

  const inProgress = progress.locator !== null || (progress.fraction > 0 && progress.fraction < 1);
  if (!inProgress) {
    return { kind: 'not-started' };
  }

  const locator = progress.locator;
  if (locator?.type === 'cbz') {
    return {
      kind: 'in-progress',
      label: POSITION_LABELS.page(locator.pageIndex + 1, locator.total),
      fraction: progress.fraction,
    };
  }
  if (locator?.type === 'pdf') {
    return {
      kind: 'in-progress',
      label: POSITION_LABELS.page(locator.pageNumber, locator.total),
      fraction: progress.fraction,
    };
  }

  return {
    kind: 'in-progress',
    label: FILE_LIST_LABELS.percent(Math.round(progress.fraction * 100)),
    fraction: progress.fraction,
  };
}

export interface FileRowProps {
  file: WorkFile;
  progress: Progress | null;
  isCurrent?: boolean;
  selectionMode: boolean;
  selected: boolean;
  busy: boolean;
  showSplit: boolean;
  onToggleSelected: (fileId: string) => void;
  onMarkRead: (fileIds: string[]) => void;
  onMarkUnread: (fileIds: string[]) => void;
  onOpenDetails: (file: WorkFile) => void;
  onOpenMove: (fileIds: string[]) => void;
  onOpenSplit: (fileIds: string[]) => void;
  onOpenDelete: (file: WorkFile) => void;
}

export function FileRow({
  file,
  progress,
  isCurrent = false,
  selectionMode,
  selected,
  busy,
  showSplit,
  onToggleSelected,
  onMarkRead,
  onMarkUnread,
  onOpenDetails,
  onOpenMove,
  onOpenSplit,
  onOpenDelete,
}: FileRowProps): ReactElement {
  const { slotRef: menuSlotRef, withTriggerFocus } = useMenuTriggerFocus();
  const state = getFileRowVisualState(progress);
  const metadataTitle = file.title?.trim() ?? '';
  const showTitle = metadataTitle.length > 0 && metadataTitle !== file.label;
  const completed = state.kind === 'completed';

  const menuItems: MenuItem[] = [
    {
      id: 'toggle-read',
      label: completed ? FILE_LIST_LABELS.markUnread : FILE_LIST_LABELS.markRead,
      icon: <IconCheck size={18} />,
      onSelect: withTriggerFocus(() => {
        if (busy) return;
        if (completed) {
          onMarkUnread([file.id]);
        } else {
          onMarkRead([file.id]);
        }
      }),
    },
    {
      id: 'technical-details',
      label: FILE_LIST_LABELS.technicalDetails,
      icon: <IconInfo size={18} />,
      onSelect: withTriggerFocus(() => onOpenDetails(file)),
    },
    {
      id: 'move-to',
      label: FILE_LIST_LABELS.moveTo,
      onSelect: withTriggerFocus(() => {
        if (busy) return;
        onOpenMove([file.id]);
      }),
    },
  ];

  if (showSplit) {
    menuItems.push({
      id: 'split',
      label: FILE_LIST_LABELS.split,
      onSelect: withTriggerFocus(() => {
        if (busy) return;
        onOpenSplit([file.id]);
      }),
    });
  }

  menuItems.push({
    id: 'delete',
    label: FILE_LIST_LABELS.deleteFile,
    icon: <IconClose size={18} />,
    danger: true,
    separatorBefore: true,
    onSelect: withTriggerFocus(() => {
      if (busy) return;
      onOpenDelete(file);
    }),
  });

  function renderState(): ReactElement {
    if (state.kind === 'completed') {
      return (
        <span className={styles.completedMark} role="img" aria-label={FILE_LIST_LABELS.read}>
          <IconCheck size={16} />
        </span>
      );
    }

    if (state.kind === 'in-progress') {
      return (
        <span className={styles.progressBlock}>
          <span className={styles.progressText}>{state.label}</span>
          <span className={styles.progressBar}>
            <ProgressBar value={state.fraction} label={FILE_LIST_LABELS.progressOf(file.label)} />
          </span>
        </span>
      );
    }

    return <span className={styles.unreadText}>{FILE_LIST_LABELS.unread}</span>;
  }

  const rowClasses = [
    styles.row,
    completed ? styles.completed : undefined,
    isCurrent ? styles.current : undefined,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <li className={rowClasses}>
      {selectionMode ? (
        <input
          type="checkbox"
          className={styles.checkbox}
          checked={selected}
          aria-label={FILE_LIST_LABELS.selectFile(file.label)}
          onChange={() => onToggleSelected(file.id)}
        />
      ) : null}

      <Link
        to={readerPath(file.id)}
        className={styles.link}
        aria-current={isCurrent ? 'true' : undefined}
      >
        <span className={styles.text}>
          <span className={styles.label}>{file.label}</span>
          {showTitle ? <span className={styles.subtitle}>{metadataTitle}</span> : null}
        </span>
        <span className={styles.state}>{renderState()}</span>
      </Link>

      <div ref={menuSlotRef} className={styles.menuSlot}>
        <Menu
          label={FILE_LIST_LABELS.moreFor(file.label)}
          align="end"
          triggerIcon={<IconMoreVertical size={18} />}
          items={menuItems}
          sheet={{
            title: file.label,
            subtitle: showTitle ? metadataTitle : undefined,
          }}
        />
      </div>
    </li>
  );
}
