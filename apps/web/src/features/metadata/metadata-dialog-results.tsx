import { useId, useState } from 'react';
import type { KeyboardEvent, ReactElement, ReactNode, RefObject } from 'react';
import type { AppSettings } from '@estante/shared';
import { METADATA_LABELS } from '../../constants/labels';
import { IconBook, Skeleton } from '../../ui';
import type { MetadataCandidate } from './anilist-mapping';
import styles from './metadata-dialog.module.css';

const SKELETON_CARDS = [
  { title: '46%', meta: '28%', line1: '92%', line2: '66%' },
  { title: '58%', meta: '32%', line1: '86%', line2: '54%' },
  { title: '40%', meta: '24%', line1: '78%', line2: '48%' },
] as const;

export function formatAuthorsAndYear(candidate: MetadataCandidate): string | null {
  const parts: string[] = [...candidate.authors];
  if (candidate.year !== null) {
    parts.push(String(candidate.year));
  }
  return parts.length > 0 ? parts.join(', ') : null;
}

interface CandidateCoverProps {
  coverUrl: string | null;
}

function CandidateCover({ coverUrl }: CandidateCoverProps): ReactElement {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const showImage = coverUrl !== null && failedUrl !== coverUrl;

  return (
    <span className={styles.coverFrame}>
      {showImage ? (
        <img
          crossOrigin="anonymous"
          referrerPolicy="no-referrer"
          src={coverUrl}
          alt=""
          className={styles.coverImage}
          onError={() => setFailedUrl(coverUrl)}
        />
      ) : (
        <span className={styles.coverPlaceholder} aria-hidden="true">
          <IconBook size={20} />
        </span>
      )}
    </span>
  );
}

export function MetadataSearchingState(): ReactElement {
  return (
    <div className={styles.cardList} aria-busy="true">
      {SKELETON_CARDS.map((widths, index) => (
        <div key={index} className={styles.skeletonCard} aria-hidden="true">
          <Skeleton className={styles.skeletonCover} />
          <div className={styles.skeletonContent}>
            <Skeleton width={widths.title} height="1rem" radius="6px" />
            <Skeleton width={widths.meta} height="0.8125rem" radius="6px" />
            <Skeleton width={widths.line1} height="0.875rem" radius="6px" />
            <Skeleton width={widths.line2} height="0.875rem" radius="6px" />
          </div>
        </div>
      ))}
    </div>
  );
}

export interface MetadataCandidateListProps {
  candidates: readonly MetadataCandidate[];
  selectedId: number | null;
  metadataLanguage: AppSettings['metadataLanguage'];
  disabled: boolean;
  radioRefs: RefObject<(HTMLInputElement | null)[]>;
  onSelect: (anilistId: number) => void;
}

export function MetadataCandidateList({
  candidates,
  selectedId,
  metadataLanguage,
  disabled,
  radioRefs,
  onSelect,
}: MetadataCandidateListProps): ReactElement {
  const groupName = useId();
  const idPrefix = useId();

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>, index: number): void {
    if (disabled || candidates.length <= 1) return;

    let nextIndex: number | null = null;
    if (event.key === 'ArrowDown' || event.key === 'ArrowRight') {
      nextIndex = (index + 1) % candidates.length;
    } else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') {
      nextIndex = (index - 1 + candidates.length) % candidates.length;
    }
    if (nextIndex === null) return;

    event.preventDefault();
    const nextCandidate = candidates[nextIndex];
    if (!nextCandidate) return;
    onSelect(nextCandidate.anilistId);
    radioRefs.current[nextIndex]?.focus();
  }

  return (
    <div className={styles.cardList} role="radiogroup" aria-label={METADATA_LABELS.results}>
      {candidates.map((candidate, index) => {
        const isSelected = candidate.anilistId === selectedId;
        const titleId = `${idPrefix}-title-${candidate.anilistId}`;
        const detailsId = `${idPrefix}-details-${candidate.anilistId}`;
        const meta = formatAuthorsAndYear(candidate);
        const hasSynopsis = candidate.description !== null && candidate.description.trim() !== '';
        const synopsisNote = hasSynopsis
          ? metadataLanguage === 'pt-BR'
            ? METADATA_LABELS.englishSynopsis
            : null
          : METADATA_LABELS.noSynopsis;
        const hasDetails = meta !== null || hasSynopsis || synopsisNote !== null;

        return (
          <label
            key={candidate.anilistId}
            className={isSelected ? `${styles.card} ${styles.cardSelected}` : styles.card}
          >
            <input
              ref={(node) => {
                radioRefs.current[index] = node;
              }}
              type="radio"
              name={groupName}
              value={String(candidate.anilistId)}
              checked={isSelected}
              disabled={disabled}
              aria-labelledby={titleId}
              aria-describedby={hasDetails ? detailsId : undefined}
              className={styles.radioInput}
              onChange={() => onSelect(candidate.anilistId)}
              onKeyDown={(event) => handleKeyDown(event, index)}
            />
            <CandidateCover coverUrl={candidate.coverUrl} />
            <span className={styles.cardContent}>
              <span id={titleId} className={styles.cardTitle}>
                {candidate.title}
              </span>
              {hasDetails ? (
                <span id={detailsId} className={styles.cardDetails}>
                  {meta !== null ? <span className={styles.cardMeta}>{meta}</span> : null}
                  {hasSynopsis ? (
                    <span className={styles.cardSynopsis}>{candidate.description}</span>
                  ) : null}
                  {synopsisNote !== null ? (
                    <span className={styles.cardNote}>{synopsisNote}</span>
                  ) : null}
                </span>
              ) : null}
            </span>
          </label>
        );
      })}
    </div>
  );
}

export interface MetadataFeedbackStateProps {
  icon: ReactNode;
  title: string;
  description?: string;
  actions: ReactNode;
  panelRef: RefObject<HTMLDivElement | null>;
}

export function MetadataFeedbackState({
  icon,
  title,
  description,
  actions,
  panelRef,
}: MetadataFeedbackStateProps): ReactElement {
  return (
    <div ref={panelRef} tabIndex={-1} className={styles.feedbackState}>
      <div className={styles.feedbackIcon} aria-hidden="true">
        {icon}
      </div>
      <h3 className={styles.feedbackTitle}>{title}</h3>
      {description !== undefined ? (
        <p className={styles.feedbackDescription}>{description}</p>
      ) : null}
      <div className={styles.feedbackActions}>{actions}</div>
    </div>
  );
}
