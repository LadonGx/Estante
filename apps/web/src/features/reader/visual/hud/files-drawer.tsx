import { useEffect, useMemo, useRef } from 'react';
import type { ReactElement } from 'react';
import { Link } from 'react-router';
import type { Progress } from '@estante/shared';
import { readerPath } from '../../../../app/routes';
import { FILE_LIST_LABELS, READER_LABELS } from '../../../../constants/labels';
import type { ReaderSession } from '../../../../data/repos';
import { ProgressBar } from '../../../../ui';
import { getFileRowVisualState } from '../../../work/file-row';
import { IconCheck } from '../../../work/work-icons';
import { ReaderSheet } from './reader-sheet';
import styles from './files-drawer.module.css';

export interface FilesDrawerProps {
  session: ReaderSession;
  isDesktop: boolean;
  onClose: () => void;
}

export function FilesDrawer({ session, isDesktop, onClose }: FilesDrawerProps): ReactElement {
  const currentLinkRef = useRef<HTMLAnchorElement>(null);

  const progressByFileId = useMemo(() => {
    const map = new Map<string, Progress>();
    for (const row of session.progress) {
      map.set(row.workFileId, row);
    }
    return map;
  }, [session.progress]);

  useEffect(() => {
    const current = currentLinkRef.current;
    if (current && typeof current.scrollIntoView === 'function') {
      current.scrollIntoView({ block: 'nearest' });
    }
  }, []);

  return (
    <ReaderSheet title={READER_LABELS.files} isDesktop={isDesktop} onClose={onClose}>
      <ul className={styles.list}>
        {session.files.map((file) => {
          const isCurrent = file.id === session.file.id;
          const state = getFileRowVisualState(progressByFileId.get(file.id) ?? null);
          const metadataTitle = file.title?.trim() ?? '';
          const showTitle = metadataTitle.length > 0 && metadataTitle !== file.label;

          const linkClasses = [
            styles.link,
            state.kind === 'completed' ? styles.completed : '',
            isCurrent ? styles.current : '',
          ]
            .filter(Boolean)
            .join(' ');

          return (
            <li key={file.id} className={styles.row}>
              <Link
                ref={isCurrent ? currentLinkRef : undefined}
                to={readerPath(file.id)}
                className={linkClasses}
                aria-current={isCurrent ? 'page' : undefined}
              >
                <span className={styles.text}>
                  <span className={styles.label}>{file.label}</span>
                  {showTitle ? <span className={styles.subtitle}>{metadataTitle}</span> : null}
                  {isCurrent ? (
                    <span className={styles.srOnly}>{READER_LABELS.currentFile}</span>
                  ) : null}
                </span>

                <span className={styles.state}>
                  {state.kind === 'completed' ? (
                    <span
                      className={styles.completedMark}
                      role="img"
                      aria-label={FILE_LIST_LABELS.read}
                    >
                      <IconCheck size={16} />
                    </span>
                  ) : state.kind === 'in-progress' ? (
                    <span className={styles.progressBlock}>
                      <span className={styles.progressText}>{state.label}</span>
                      <span className={styles.progressBar}>
                        <ProgressBar
                          value={state.fraction}
                          label={FILE_LIST_LABELS.progressOf(file.label)}
                        />
                      </span>
                    </span>
                  ) : (
                    <span
                      className={styles.unreadDot}
                      role="img"
                      aria-label={FILE_LIST_LABELS.unread}
                    />
                  )}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </ReaderSheet>
  );
}
