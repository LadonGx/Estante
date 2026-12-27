import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent, DragEvent, ReactElement } from 'react';
import { DESKTOP_QUERY, useMediaQuery } from '../../app/use-media-query';
import { LIBRARY_LABELS } from '../../constants/labels';
import { Button, EmptyState, IconLibrary, IconSearch } from '../../ui';
import { ComicKindPicker, type ComicKind } from '../import/comic-kind-picker';
import { getImportQueue } from '../import/import-queue';
import { IconBookmark } from './library-icons';
import styles from './library-empty.module.css';

export type LibraryEmptyProps =
  | { variant: 'empty-library'; savedComicKind: ComicKind }
  | { variant: 'no-results'; term: string; onClearSearch: () => void }
  | { variant: 'empty-tab'; name: string; isCategory: boolean; onShowAll: () => void };

function carriesFiles(transfer: DataTransfer | null): boolean {
  return transfer !== null && Array.from(transfer.types).includes('Files');
}

/** The first screen: choose or drop files, without leaving the Library. */
function EmptyLibrary({ savedComicKind }: { savedComicKind: ComicKind }): ReactElement {
  const isWide = useMediaQuery(DESKTOP_QUERY);
  const [chosenKind, setChosenKind] = useState<ComicKind | null>(null);
  const [dragging, setDragging] = useState(false);
  const dragDepthRef = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const comicKind = chosenKind ?? savedComicKind;

  // A file dropped beside the area must not be opened by the browser, which would leave the app.
  useEffect(() => {
    function refuse(event: globalThis.DragEvent): void {
      // The area has already taken it.
      if (event.defaultPrevented || !carriesFiles(event.dataTransfer)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'none';
    }
    window.addEventListener('dragover', refuse);
    window.addEventListener('drop', refuse);
    return () => {
      window.removeEventListener('dragover', refuse);
      window.removeEventListener('drop', refuse);
    };
  }, []);

  function enqueue(files: FileList | null): void {
    if (!files || files.length === 0) return;
    getImportQueue().add(Array.from(files), comicKind);
  }

  function handleInputChange(event: ChangeEvent<HTMLInputElement>): void {
    enqueue(event.currentTarget.files);
    event.currentTarget.value = '';
  }

  function handleDragEnter(event: DragEvent<HTMLDivElement>): void {
    if (!carriesFiles(event.dataTransfer)) return;
    event.preventDefault();
    dragDepthRef.current += 1;
    setDragging(true);
  }

  function handleDragOver(event: DragEvent<HTMLDivElement>): void {
    if (!carriesFiles(event.dataTransfer)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  }

  function handleDragLeave(): void {
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setDragging(false);
  }

  function handleDrop(event: DragEvent<HTMLDivElement>): void {
    if (!carriesFiles(event.dataTransfer)) return;
    event.preventDefault();
    dragDepthRef.current = 0;
    setDragging(false);
    enqueue(event.dataTransfer.files);
  }

  return (
    <div
      className={styles.drop}
      data-testid="library-drop-area"
      data-dragging={dragging || undefined}
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <span className={styles.icon} aria-hidden="true">
        <IconLibrary size={32} />
      </span>
      <h2 className={styles.title}>{LIBRARY_LABELS.emptyTitle}</h2>
      <p className={styles.description}>
        {isWide ? LIBRARY_LABELS.emptyDescriptionDrop : LIBRARY_LABELS.emptyDescriptionPick}
      </p>
      <Button variant="primary" className={styles.choose} onClick={() => inputRef.current?.click()}>
        {LIBRARY_LABELS.chooseFiles}
      </Button>
      <input
        ref={inputRef}
        type="file"
        multiple
        hidden
        accept=".cbz,.cbr,.epub,.pdf"
        onChange={handleInputChange}
      />
      <ComicKindPicker value={comicKind} onChange={setChosenKind} />
    </div>
  );
}

export function LibraryEmpty(props: LibraryEmptyProps): ReactElement {
  if (props.variant === 'empty-library') {
    return <EmptyLibrary savedComicKind={props.savedComicKind} />;
  }

  if (props.variant === 'no-results') {
    return (
      <EmptyState
        variant="page"
        icon={<IconSearch size={32} />}
        title={LIBRARY_LABELS.noResultsFor(props.term)}
        description={LIBRARY_LABELS.noResultsHint}
        action={
          <Button variant="primary" onClick={props.onClearSearch}>
            {LIBRARY_LABELS.clearSearch}
          </Button>
        }
      />
    );
  }

  return (
    <EmptyState
      variant="page"
      icon={props.isCategory ? <IconBookmark size={32} /> : <IconLibrary size={32} />}
      title={LIBRARY_LABELS.emptyTab(props.name)}
      description={props.isCategory ? LIBRARY_LABELS.emptyCategoryHint : undefined}
      action={
        <Button variant="primary" onClick={props.onShowAll}>
          {LIBRARY_LABELS.showAll}
        </Button>
      }
    />
  );
}
