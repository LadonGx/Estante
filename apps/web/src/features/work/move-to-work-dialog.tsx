import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, ReactElement } from 'react';
import { toSortTitle, type Work } from '@estante/shared';
import { KIND_SINGULAR_LABELS, MOVE_LABELS } from '../../constants/labels';
import { workRepo } from '../../data/repos';
import { Button, Dialog } from '../../ui';
import { WorkCover } from '../covers/work-cover';
import styles from './move-to-work-dialog.module.css';

export interface MoveToWorkDialogProps {
  open: boolean;
  currentWorkId: string;
  onClose: () => void;
  onConfirm: (target: Work) => void;
}

function sortByTitle(a: Work, b: Work): number {
  return a.sortTitle.localeCompare(b.sortTitle, 'pt-BR');
}

/**
 * "Mover para obra…": loads the active works once per opening (not live), excludes the current
 * work, and lets the user pick a target with a case- and accent-insensitive search.
 */
export function MoveToWorkDialog({
  open,
  currentWorkId,
  onClose,
  onConfirm,
}: MoveToWorkDialogProps): ReactElement {
  const searchId = useId();
  const optionRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const nextSessionKey = open ? currentWorkId : null;
  const [sessionKey, setSessionKey] = useState<string | null>(nextSessionKey);
  const [works, setWorks] = useState<Work[] | null>(null);
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (sessionKey !== nextSessionKey) {
    setSessionKey(nextSessionKey);
    if (open) {
      setWorks(null);
      setQuery('');
      setSelectedId(null);
      setSubmitting(false);
    }
  }

  useEffect(() => {
    if (!open) return;

    let cancelled = false;
    workRepo
      .list()
      .then((all) => {
        if (cancelled) return;
        const others = all.filter((work) => work.id !== currentWorkId).sort(sortByTitle);
        setWorks(others);
      })
      .catch(() => {
        if (!cancelled) setWorks([]);
      });

    return () => {
      cancelled = true;
    };
  }, [open, currentWorkId]);

  const filteredWorks = useMemo(() => {
    if (works === null) return [];
    const needle = toSortTitle(query);
    if (needle === '') return works;
    return works.filter((work) => toSortTitle(work.title).includes(needle));
  }, [works, query]);

  const selectedWork = filteredWorks.find((work) => work.id === selectedId) ?? null;

  function handleClose(): void {
    if (submitting) return;
    onClose();
  }

  function handleConfirm(): void {
    if (selectedWork === null || submitting) return;
    setSubmitting(true);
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
    if (works === null) {
      return <div className={styles.results} aria-busy="true" />;
    }
    if (works.length === 0) {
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
              onClick={() => setSelectedId(work.id)}
              onKeyDown={(event) => handleOptionKeyDown(event, index)}
            >
              <span className={styles.coverSlot}>
                <WorkCover
                  coverKey={work.coverKey}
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
          <Button variant="ghost" onClick={handleClose} disabled={submitting}>
            {MOVE_LABELS.cancel}
          </Button>
          <Button
            variant="primary"
            onClick={handleConfirm}
            disabled={selectedWork === null || submitting}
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
          disabled={submitting}
          onChange={(event) => setQuery(event.target.value)}
        />
        {renderResults()}
      </div>
    </Dialog>
  );
}
