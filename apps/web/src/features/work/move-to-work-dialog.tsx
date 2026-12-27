import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, ReactElement } from 'react';
import { displayCoverKey, toSortTitle, type Work } from '@estante/shared';
import {
  FEEDBACK_LABELS,
  KIND_SINGULAR_LABELS,
  LOADING_LABELS,
  MOVE_LABELS,
} from '../../constants/labels';
import { workRepo } from '../../data/repos';
import {
  Button,
  Dialog,
  Skeleton,
  SkeletonScreen,
  useDelayedLoading,
  useToast,
  type ToastContextValue,
} from '../../ui';
import { WorkCover } from '../covers/work-cover';
import { quotaErrorDescription } from '../settings/settings-feedback';
import styles from './move-to-work-dialog.module.css';

export interface MoveToWorkDialogProps {
  open: boolean;
  currentWorkId: string;
  busy?: boolean;
  onClose: () => void;
  onConfirm: (target: Work) => void;
}

type LoadState = { status: 'loading' } | { status: 'loaded'; works: Work[] } | { status: 'error' };

const MOVE_LOAD_TOAST_KEY = 'move-to-work:load';
const SKELETON_ROW_WIDTHS = ['64%', '50%', '72%', '56%'] as const;

let loadWorksSeq = 0;

interface LoadWorksHooks {
  onStart?: () => void;
  onSuccess?: (works: Work[]) => void;
  onError?: () => void;
  isSuppressed?: () => boolean;
}

function sortByTitle(a: Work, b: Work): number {
  return a.sortTitle.localeCompare(b.sortTitle, 'pt-BR');
}

function loadWorksForMove(
  currentWorkId: string,
  toast: ToastContextValue,
  hooks?: LoadWorksHooks,
): void {
  const seq = ++loadWorksSeq;
  hooks?.onStart?.();

  void workRepo
    .list()
    .then((all) => {
      if (seq !== loadWorksSeq) return;
      toast.dismiss(MOVE_LOAD_TOAST_KEY);
      const others = all.filter((work) => work.id !== currentWorkId).sort(sortByTitle);
      hooks?.onSuccess?.(others);
    })
    .catch((error: unknown) => {
      if (seq !== loadWorksSeq) return;
      if (hooks?.isSuppressed?.()) return;
      hooks?.onError?.();
      toast.show({
        key: MOVE_LOAD_TOAST_KEY,
        tone: 'error',
        message: FEEDBACK_LABELS.loadWorksFailed,
        description: quotaErrorDescription(error),
        action: {
          label: FEEDBACK_LABELS.retry,
          onClick: () => {
            loadWorksForMove(currentWorkId, toast, {
              onStart: hooks?.onStart,
              onSuccess: hooks?.onSuccess,
              onError: hooks?.onError,
            });
          },
        },
      });
    });
}

/**
 * "Mover para obra…": loads the active works once per opening (not live), excludes the current
 * work, and lets the user pick a target with a case- and accent-insensitive search.
 */
export function MoveToWorkDialog({
  open,
  currentWorkId,
  busy,
  onClose,
  onConfirm,
}: MoveToWorkDialogProps): ReactElement {
  const toast = useToast();
  const searchId = useId();
  const optionRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const nextSessionKey = open ? currentWorkId : null;
  const [sessionKey, setSessionKey] = useState<string | null>(nextSessionKey);
  const [loadState, setLoadState] = useState<LoadState>({ status: 'loading' });
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (sessionKey !== nextSessionKey) {
    setSessionKey(nextSessionKey);
    if (open) {
      setLoadState({ status: 'loading' });
      setQuery('');
      setSelectedId(null);
      setSubmitting(false);
    }
  }

  const isSubmitting = busy ?? submitting;
  const isLoading = open && loadState.status === 'loading';
  const showSkeleton = useDelayedLoading(isLoading);

  useEffect(() => {
    if (!open) return;

    let active = true;
    loadWorksForMove(currentWorkId, toast, {
      onStart: () => {
        if (active) setLoadState({ status: 'loading' });
      },
      onSuccess: (others) => {
        if (active) setLoadState({ status: 'loaded', works: others });
      },
      onError: () => {
        if (active) setLoadState({ status: 'error' });
      },
      isSuppressed: () => !active,
    });

    return () => {
      active = false;
    };
  }, [open, currentWorkId, toast]);

  const filteredWorks = useMemo(() => {
    if (loadState.status !== 'loaded') return [];
    const needle = toSortTitle(query);
    if (needle === '') return loadState.works;
    return loadState.works.filter((work) => toSortTitle(work.title).includes(needle));
  }, [loadState, query]);

  const selectedWork = filteredWorks.find((work) => work.id === selectedId) ?? null;

  function handleClose(): void {
    if (isSubmitting) return;
    onClose();
  }

  function handleConfirm(): void {
    if (selectedWork === null || isSubmitting) return;
    if (busy === undefined) {
      setSubmitting(true);
    }
    onConfirm(selectedWork);
  }

  function selectAndFocus(index: number): void {
    const work = filteredWorks[index];
    if (!work) return;
    setSelectedId(work.id);
    optionRefs.current[index]?.focus();
  }

  function handleOptionKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number): void {
    const count = filteredWorks.length;
    if (count === 0) return;

    switch (event.key) {
      case 'ArrowRight':
      case 'ArrowDown': {
        event.preventDefault();
        selectAndFocus((index + 1) % count);
        break;
      }
      case 'ArrowLeft':
      case 'ArrowUp': {
        event.preventDefault();
        selectAndFocus((index - 1 + count) % count);
        break;
      }
      case 'Home': {
        event.preventDefault();
        selectAndFocus(0);
        break;
      }
      case 'End': {
        event.preventDefault();
        selectAndFocus(count - 1);
        break;
      }
      default:
        break;
    }
  }

  function renderResults(): ReactElement {
    if (loadState.status === 'loading' || showSkeleton) {
      if (showSkeleton) {
        return (
          <SkeletonScreen label={LOADING_LABELS.works} className={styles.results}>
            {SKELETON_ROW_WIDTHS.map((titleWidth, index) => (
              <div
                key={index}
                className={`${styles.option} ${styles.skeletonOption}`}
                aria-hidden="true"
              >
                <span className={styles.coverSlot}>
                  <Skeleton className={styles.skeletonCover} />
                </span>
                <span className={`${styles.optionText} ${styles.skeletonText}`}>
                  <Skeleton width={titleWidth} className={styles.skeletonTitle} />
                  <Skeleton width={52} className={styles.skeletonKind} />
                </span>
              </div>
            ))}
          </SkeletonScreen>
        );
      }
      return <div className={styles.results} aria-busy="true" />;
    }
    if (loadState.status === 'error') {
      return <div className={styles.results} />;
    }
    if (loadState.works.length === 0) {
      return <p className={styles.message}>{MOVE_LABELS.empty}</p>;
    }
    if (filteredWorks.length === 0) {
      return <p className={styles.message}>{MOVE_LABELS.noResults}</p>;
    }

    return (
      <div className={styles.results} role="radiogroup" aria-label={MOVE_LABELS.title}>
        {filteredWorks.map((work, index) => {
          const isSelected = selectedWork?.id === work.id;
          const isTabbable = isSelected || (selectedWork === null && index === 0);

          return (
            <button
              key={work.id}
              ref={(element) => {
                optionRefs.current[index] = element;
              }}
              type="button"
              role="radio"
              aria-checked={isSelected}
              tabIndex={isTabbable ? 0 : -1}
              className={isSelected ? `${styles.option} ${styles.selected}` : styles.option}
              disabled={isSubmitting}
              onClick={() => setSelectedId(work.id)}
              onKeyDown={(event) => handleOptionKeyDown(event, index)}
            >
              <span className={styles.coverSlot}>
                <WorkCover
                  coverKey={displayCoverKey(work)}
                  title={work.title}
                  size="sm"
                  className={styles.cover}
                />
              </span>
              <span className={styles.optionText}>
                <span className={styles.optionTitle}>{work.title}</span>
                <span className={styles.optionKind}>{KIND_SINGULAR_LABELS[work.kind]}</span>
              </span>
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <Dialog
      open={open}
      onClose={handleClose}
      title={MOVE_LABELS.title}
      footer={
        <>
          <Button variant="ghost" onClick={handleClose} disabled={isSubmitting}>
            {MOVE_LABELS.cancel}
          </Button>
          <Button
            variant="primary"
            onClick={handleConfirm}
            busy={isSubmitting}
            disabled={!isSubmitting && selectedWork === null}
          >
            {MOVE_LABELS.move}
          </Button>
        </>
      }
    >
      <div className={styles.container}>
        <label htmlFor={searchId} className="visually-hidden">
          {MOVE_LABELS.search}
        </label>
        <input
          id={searchId}
          type="search"
          className={styles.search}
          placeholder={MOVE_LABELS.search}
          value={query}
          disabled={isSubmitting}
          onChange={(event) => setQuery(event.target.value)}
        />
        {renderResults()}
      </div>
    </Dialog>
  );
}
