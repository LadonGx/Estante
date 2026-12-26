/** "Este arquivo não está mais aqui", with "Importar de novo" (spec 12). */
import { useCallback, useRef, useState, useSyncExternalStore } from 'react';
import type { ChangeEvent, ReactElement } from 'react';
import type { WorkFile } from '@estante/shared';
import { READER_ERROR_LABELS, REIMPORT_LABELS } from '../../constants/labels';
import { Button } from '../../ui';
import {
  getReimportState,
  startReimport,
  subscribeReimport,
  type ReimportFailure,
  type ReimportState,
} from '../import/reimport-file';
import { BackToWorkLink, ReaderErrorScreen, type ReaderErrorScreenProps } from './reader-error';
import styles from './reader-error.module.css';

export function useReimportState(fileId: string): ReimportState {
  const read = useCallback(() => getReimportState(fileId), [fileId]);
  return useSyncExternalStore(subscribeReimport, read);
}

const FAILURE_TEXT: Record<ReimportFailure, string> = {
  different: REIMPORT_LABELS.differentFile,
  quota: REIMPORT_LABELS.noSpace,
  failed: REIMPORT_LABELS.failed,
};

function lineOf({ step, failure }: ReimportState): string {
  if (step?.phase === 'reading') return REIMPORT_LABELS.reading(step.percent);
  if (step?.phase === 'converting') return REIMPORT_LABELS.converting;
  if (step?.phase === 'saving') return REIMPORT_LABELS.saving;
  return failure ? FAILURE_TEXT[failure] : '';
}

/** The file picker only offers what the original import could have been. */
function acceptOf(file: WorkFile): string {
  if (file.format !== 'cbz') return `.${file.format}`;
  return file.originalFormat === 'cbr' ? '.cbz,.cbr' : '.cbz';
}

export interface MissingFileScreenProps extends Pick<
  ReaderErrorScreenProps,
  'className' | 'theme' | 'backgroundColor' | 'background'
> {
  file: WorkFile;
  workId: string;
}

export function MissingFileScreen({
  file,
  workId,
  ...screen
}: MissingFileScreenProps): ReactElement {
  const inputRef = useRef<HTMLInputElement>(null);
  const state = useReimportState(file.id);
  const line = lineOf(state);

  // Screen readers hear each step once, not every percent.
  const phase = state.step?.phase ?? state.failure ?? '';
  const [announced, setAnnounced] = useState({ phase, text: line });
  if (announced.phase !== phase) setAnnounced({ phase, text: line });

  function handleChange(event: ChangeEvent<HTMLInputElement>): void {
    const picked = event.target.files?.[0];
    // The same file can be chosen again after a failure.
    event.target.value = '';
    if (picked) void startReimport(file, picked);
  }

  return (
    <ReaderErrorScreen
      kind="missing"
      {...screen}
      actions={
        <>
          <Button variant="primary" busy={state.running} onClick={() => inputRef.current?.click()}>
            {READER_ERROR_LABELS.reimport}
          </Button>
          <BackToWorkLink workId={workId} />
        </>
      }
    >
      <input
        ref={inputRef}
        type="file"
        accept={acceptOf(file)}
        hidden
        data-testid="reimport-input"
        onChange={handleChange}
      />
      <p className={styles.line}>{line}</p>
      <span className="visually-hidden" role="status">
        {announced.text}
      </span>
    </ReaderErrorScreen>
  );
}
