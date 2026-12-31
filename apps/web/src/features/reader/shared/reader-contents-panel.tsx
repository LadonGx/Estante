import { useEffect, useRef } from 'react';
import type { ReactElement, RefObject } from 'react';
import type { ReaderLayout } from '../../../app/use-media-query';
import { READER_CONTROLS_LABELS } from '../../../constants/labels';
import { Sheet } from '../../../ui';
import { ReaderDrawer } from './reader-drawer';
import { scrollRowIntoContainer } from './scroll-row';
import styles from './reader-contents-panel.module.css';

export interface ContentsNode {
  /** Unique in the whole tree: two entries may lead to the same place. */
  id: string;
  label: string;
  /** Percent of the book where it starts; nothing is shown without it. */
  start?: number | null;
  disabled?: boolean;
  /** Why it is disabled. */
  disabledHint?: string;
  children: readonly ContentsNode[];
}

export interface ReaderContentsPanelProps {
  open: boolean;
  layout: ReaderLayout;
  workTitle: string;
  nodes: readonly ContentsNode[];
  currentId: string | null;
  onSelect(id: string): void;
  onClose: () => void;
}

/** Deeper levels stop indenting here, so a narrow screen keeps room for the titles. */
const MAX_INDENT_LEVEL = 3;

interface ListProps {
  nodes: readonly ContentsNode[];
  depth: number;
  currentId: string | null;
  currentRef: RefObject<HTMLButtonElement | null>;
  onChoose(id: string): void;
}

function ContentsRow({
  node,
  depth,
  currentId,
  currentRef,
  onChoose,
}: Omit<ListProps, 'nodes'> & { node: ContentsNode }): ReactElement {
  const isCurrent = node.id === currentId;
  const disabled = node.disabled === true;
  const start = node.start ?? null;
  const hint = disabled ? node.disabledHint : undefined;

  return (
    <li>
      <button
        ref={isCurrent ? currentRef : undefined}
        type="button"
        className={isCurrent ? `${styles.item} ${styles.current}` : styles.item}
        aria-current={isCurrent ? 'true' : undefined}
        title={hint}
        disabled={disabled}
        onClick={() => onChoose(node.id)}
      >
        <span className={styles.label}>{node.label}</span>{' '}
        {isCurrent ? (
          <span className="visually-hidden">{READER_CONTROLS_LABELS.currentEntry} </span>
        ) : null}
        {hint !== undefined ? <span className="visually-hidden">{hint} </span> : null}
        {start !== null ? (
          <>
            <span className={styles.start} aria-hidden="true">
              {READER_CONTROLS_LABELS.entryStart(start)}
            </span>
            <span className="visually-hidden">{READER_CONTROLS_LABELS.entryStartFull(start)}</span>
          </>
        ) : null}
      </button>
      {node.children.length > 0 ? (
        <ContentsList
          nodes={node.children}
          depth={depth + 1}
          currentId={currentId}
          currentRef={currentRef}
          onChoose={onChoose}
        />
      ) : null}
    </li>
  );
}

function ContentsList({ nodes, depth, ...row }: ListProps): ReactElement {
  const indented = depth > 0 && depth <= MAX_INDENT_LEVEL;
  return (
    <ul className={indented ? `${styles.list} ${styles.indented}` : styles.list}>
      {nodes.map((node) => (
        <ContentsRow key={node.id} node={node} depth={depth} {...row} />
      ))}
    </ul>
  );
}

function Contents({
  nodes,
  currentId,
  onChoose,
}: Pick<ListProps, 'nodes' | 'currentId' | 'onChoose'>): ReactElement {
  const currentRef = useRef<HTMLButtonElement>(null);

  // A frame later: a sheet opens its dialog after this effect, and nothing has a size before that.
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      if (currentRef.current) scrollRowIntoContainer(currentRef.current);
    });
    return () => cancelAnimationFrame(frame);
  }, [currentId]);

  return (
    <nav aria-label={READER_CONTROLS_LABELS.contents}>
      <ContentsList
        nodes={nodes}
        depth={0}
        currentId={currentId}
        currentRef={currentRef}
        onChoose={onChoose}
      />
    </nav>
  );
}

/** The table of contents of a book or a document. Choosing an entry closes it. */
export function ReaderContentsPanel({
  open,
  layout,
  workTitle,
  nodes,
  currentId,
  onSelect,
  onClose,
}: ReaderContentsPanelProps): ReactElement | null {
  const title = READER_CONTROLS_LABELS.contents;
  const contents = (
    <Contents
      nodes={nodes}
      currentId={currentId}
      onChoose={(id) => {
        onSelect(id);
        onClose();
      }}
    />
  );

  if (layout === 'desktop') {
    if (!open) return null;
    return (
      <ReaderDrawer title={title} subtitle={workTitle} onClose={onClose}>
        {contents}
      </ReaderDrawer>
    );
  }

  return (
    <Sheet open={open} onClose={onClose} title={title} subtitle={workTitle} backdrop="light">
      {contents}
    </Sheet>
  );
}
