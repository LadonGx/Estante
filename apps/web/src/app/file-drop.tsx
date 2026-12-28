import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import { IMPORT_LABELS } from '../constants/labels';
import type { ComicKind } from '../features/import/comic-kind-picker';
import { getImportQueue } from '../features/import/import-queue';
import { IconImport } from '../ui';
import styles from './file-drop.module.css';

/**
 * Clears the outline if `dragover` stops arriving (e.g., an element under the pointer was removed
 * from the DOM or the drag ended outside the window without firing `dragleave`). Long enough not
 * to flicker between stationary `dragover` ticks (~350 ms per spec).
 */
export const DRAG_IDLE_MS = 500;

interface FileDropRegistry {
  setRouteAccepting: (accepting: boolean) => void;
  setSavedComicKind: (kind: ComicKind) => void;
  setComicKindOverride: (kind: ComicKind | null) => void;
}

const FileDropContext = createContext<FileDropRegistry | null>(null);

function carriesFiles(transfer: DataTransfer | null): boolean {
  return transfer !== null && Array.from(transfer.types).includes('Files');
}

/**
 * Prevents the browser from opening a file dropped inside a sub-document (such as the EPUB
 * reader's iframe). Text drags inside the document are left untouched.
 */
export function guardDocumentFileDrop(doc: Document): () => void {
  function refuse(event: DragEvent): void {
    if (!carriesFiles(event.dataTransfer)) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'none';
  }

  doc.addEventListener('dragover', refuse);
  doc.addEventListener('drop', refuse);
  return () => {
    doc.removeEventListener('dragover', refuse);
    doc.removeEventListener('drop', refuse);
  };
}

/** Reports whether the currently mounted shell route accepts file drops and its saved comic kind. */
export function useFileDropRoute(accepting: boolean, savedComicKind: ComicKind): void {
  const registry = useContext(FileDropContext);

  useLayoutEffect(() => {
    if (!registry) return;
    registry.setRouteAccepting(accepting);
    registry.setSavedComicKind(savedComicKind);
  }, [registry, accepting, savedComicKind]);

  useLayoutEffect(() => {
    if (!registry) return;
    return () => {
      registry.setRouteAccepting(false);
    };
  }, [registry]);
}

/** Lets the empty library pass an unsaved or failed HQ/Mangá choice to the window drop handler. */
export function useComicKindOverride(kind: ComicKind | null): void {
  const registry = useContext(FileDropContext);

  useLayoutEffect(() => {
    if (!registry) return;
    registry.setComicKindOverride(kind);
    return () => {
      registry.setComicKindOverride(null);
    };
  }, [registry, kind]);
}

export interface FileDropProps {
  children: ReactNode;
}

/**
 * Mounted once around the whole app so dropping a file never navigates away and loses the import
 * queue. Accepts files only on Biblioteca and Importar; refuses everywhere else.
 */
export function FileDrop({ children }: FileDropProps): ReactElement {
  const [dragging, setDragging] = useState(false);
  const acceptingRef = useRef(false);
  const savedKindRef = useRef<ComicKind>('comic');
  const overrideKindRef = useRef<ComicKind | null>(null);
  const idleTimerRef = useRef<number | null>(null);

  const registry = useMemo<FileDropRegistry>(
    () => ({
      setRouteAccepting(accepting) {
        acceptingRef.current = accepting;
        if (!accepting) {
          if (idleTimerRef.current !== null) {
            window.clearTimeout(idleTimerRef.current);
            idleTimerRef.current = null;
          }
          setDragging(false);
        }
      },
      setSavedComicKind(kind) {
        savedKindRef.current = kind;
      },
      setComicKindOverride(kind) {
        overrideKindRef.current = kind;
      },
    }),
    [],
  );

  useEffect(() => {
    function clearDrag(): void {
      if (idleTimerRef.current !== null) {
        window.clearTimeout(idleTimerRef.current);
        idleTimerRef.current = null;
      }
      setDragging(false);
    }

    function keepDragging(): void {
      setDragging(true);
      if (idleTimerRef.current !== null) {
        window.clearTimeout(idleTimerRef.current);
      }
      idleTimerRef.current = window.setTimeout(() => {
        idleTimerRef.current = null;
        setDragging(false);
      }, DRAG_IDLE_MS);
    }

    function handleDragEnter(event: DragEvent): void {
      if (!carriesFiles(event.dataTransfer) || !acceptingRef.current) return;
      keepDragging();
    }

    function handleDragOver(event: DragEvent): void {
      if (!carriesFiles(event.dataTransfer)) return;
      if (!event.defaultPrevented) {
        event.preventDefault();
        if (event.dataTransfer) {
          event.dataTransfer.dropEffect = acceptingRef.current ? 'copy' : 'none';
        }
      }
      if (acceptingRef.current) {
        keepDragging();
      } else {
        clearDrag();
      }
    }

    function handleDragLeave(event: DragEvent): void {
      if (event.relatedTarget === null) {
        clearDrag();
      }
    }

    function handleDrop(event: DragEvent): void {
      clearDrag();
      if (!carriesFiles(event.dataTransfer)) return;
      // An inner drop area may already have taken this drop.
      if (event.defaultPrevented) return;
      event.preventDefault();
      if (!acceptingRef.current) return;
      const files = Array.from(event.dataTransfer?.files ?? []);
      if (files.length === 0) return;
      getImportQueue().add(files, overrideKindRef.current ?? savedKindRef.current);
    }

    function handleKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape') {
        clearDrag();
      }
    }

    window.addEventListener('dragenter', handleDragEnter);
    window.addEventListener('dragover', handleDragOver);
    window.addEventListener('dragleave', handleDragLeave);
    window.addEventListener('drop', handleDrop);
    window.addEventListener('dragend', clearDrag);
    window.addEventListener('blur', clearDrag);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      if (idleTimerRef.current !== null) {
        window.clearTimeout(idleTimerRef.current);
        idleTimerRef.current = null;
      }
      window.removeEventListener('dragenter', handleDragEnter);
      window.removeEventListener('dragover', handleDragOver);
      window.removeEventListener('dragleave', handleDragLeave);
      window.removeEventListener('drop', handleDrop);
      window.removeEventListener('dragend', clearDrag);
      window.removeEventListener('blur', clearDrag);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  return (
    <FileDropContext.Provider value={registry}>
      {children}
      {dragging ? (
        <div className={styles.overlay} data-testid="file-drop-overlay">
          <div className={styles.badge}>
            <span className={styles.icon}>
              <IconImport size={22} />
            </span>
            <span className={styles.label}>{IMPORT_LABELS.dropToImport}</span>
          </div>
        </div>
      ) : null}
    </FileDropContext.Provider>
  );
}
