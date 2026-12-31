import { useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent, ReactElement } from 'react';
import { PDF_LABELS } from '../../../../constants/labels';
import styles from './pdf-page-field.module.css';

export interface PdfPageFieldProps {
  pageNumber: number;
  numPages: number;
  onPageJump: (pageNumber: number) => void;
}

function parseTargetPage(raw: string, numPages: number): number | null {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > numPages) return null;
  return parsed;
}

/** "3 / 48" in the middle of the top stepper; a click turns it into a field. */
export function PdfPageField({
  pageNumber,
  numPages,
  onPageJump,
}: PdfPageFieldProps): ReactElement {
  const [isEditing, setIsEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const pageButtonRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const restoreFocusRef = useRef(false);
  const closingRef = useRef(false);

  useLayoutEffect(() => {
    if (isEditing) {
      const input = inputRef.current;
      if (input) {
        input.focus();
        input.select();
      }
      return;
    }

    if (restoreFocusRef.current) {
      restoreFocusRef.current = false;
      pageButtonRef.current?.focus();
    }
  }, [isEditing]);

  function startEditing(): void {
    closingRef.current = false;
    setDraft(String(pageNumber));
    setIsEditing(true);
  }

  function closeEditor(): void {
    closingRef.current = true;
    restoreFocusRef.current = true;
    setIsEditing(false);
  }

  function handleInputKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
    // Nothing typed here is a command of the reader.
    event.stopPropagation();
    if (event.key === 'Enter') {
      event.preventDefault();
      const target = parseTargetPage(draft, numPages);
      if (target !== null) onPageJump(target);
      closeEditor();
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      closeEditor();
    }
  }

  function handleInputBlur(): void {
    if (closingRef.current) {
      closingRef.current = false;
      return;
    }
    setIsEditing(false);
  }

  if (isEditing) {
    return (
      <span className={styles.editor}>
        <input
          ref={inputRef}
          type="text"
          inputMode="numeric"
          aria-label={PDF_LABELS.pageInput}
          className={styles.input}
          value={draft}
          size={Math.max(2, String(numPages).length)}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={handleInputKeyDown}
          onBlur={handleInputBlur}
        />
        <span className={styles.total}>{PDF_LABELS.pageOf(numPages)}</span>
      </span>
    );
  }

  return (
    <button
      ref={pageButtonRef}
      type="button"
      className={styles.button}
      aria-label={PDF_LABELS.pageIndicator(pageNumber, numPages)}
      onClick={startEditing}
    >
      <span>{pageNumber}</span> <span className={styles.total}>{PDF_LABELS.pageOf(numPages)}</span>
    </button>
  );
}
