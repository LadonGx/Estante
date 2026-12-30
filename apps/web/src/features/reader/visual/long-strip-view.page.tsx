import { memo, useLayoutEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { LOADING_LABELS, READER_LABELS } from '../../../constants/labels';
import { Skeleton, useDelayedLoading } from '../../../ui';
import { PageFailed } from '../reader-error';
import { useReaderSettled } from '../reader-shell';
import { PagePicture } from './page-picture';
import type { CropRect, Size } from './page-size';
import type { PageSource } from './types';
import { usePageImage } from './use-page-image';
import styles from './long-strip-view.module.css';

export interface LongStripPageProps {
  source: PageSource;
  pageIndex: number;
  total: number;
  /** The place and size computed for this page: what is on screen is exactly this. */
  left: number;
  offsetY: number;
  width: number;
  height: number;
  crop: CropRect | null;
  cropBorders: boolean;
  filter?: string;
  onMeasured(pageIndex: number, natural: Size, crop: CropRect | null): void;
  /** Loaded or failed, and no longer behind its placeholder. */
  onSettled(pageIndex: number, settled: boolean): void;
  onSkip(pageIndex: number): void;
}

/** Memoized: a moving slider renders only the pages whose own place or look changed. */
export const LongStripPage = memo(function LongStripPage({
  source,
  pageIndex,
  total,
  left,
  offsetY,
  width,
  height,
  crop,
  cropBorders,
  filter,
  onMeasured,
  onSettled,
  onSkip,
}: LongStripPageProps): ReactElement {
  const [attempt, setAttempt] = useState(0);
  const { url, failed, crop: found } = usePageImage(source, pageIndex, true, attempt, cropBorders);
  const [picture, setPicture] = useState<{ url: string; natural: Size } | null>(null);
  const [errorUrl, setErrorUrl] = useState<string | null>(null);

  const isFailed = failed || (url !== null && errorUrl === url);
  const natural = picture !== null && picture.url === url ? picture.natural : null;
  const imageReady = !isFailed && natural !== null;
  const placeholder = useDelayedLoading(!imageReady && !isFailed) && !isFailed;
  // The page takes its real size only once the placeholder is allowed to leave.
  const isLoaded = imageReady && !placeholder;
  useReaderSettled(url !== null || isFailed);

  useLayoutEffect(() => {
    if (isLoaded && natural !== null) onMeasured(pageIndex, natural, found);
  }, [isLoaded, natural, found, pageIndex, onMeasured]);

  const settled = isLoaded || isFailed;
  useLayoutEffect(() => {
    onSettled(pageIndex, settled);
    return () => onSettled(pageIndex, false);
  }, [settled, pageIndex, onSettled]);

  return (
    <div
      data-index={pageIndex}
      data-loaded={isLoaded ? 'true' : 'false'}
      data-settled={settled ? 'true' : 'false'}
      className={styles.pageItem}
      style={{
        transform: `translateY(${offsetY}px)`,
        left: `${left}px`,
        width: `${width}px`,
        height: `${height}px`,
      }}
      aria-busy={placeholder || undefined}
    >
      {placeholder ? (
        <>
          <span className="visually-hidden">{LOADING_LABELS.page(pageIndex + 1)}</span>
          <Skeleton className={styles.pagePlaceholder} radius={0} />
        </>
      ) : null}
      {isFailed ? (
        <PageFailed
          className={styles.pageFailed}
          pageNumber={pageIndex + 1}
          onRetry={() => setAttempt((current) => current + 1)}
          onSkip={() => onSkip(pageIndex)}
        />
      ) : url !== null ? (
        <PagePicture
          url={url}
          alt={READER_LABELS.pageAlt(pageIndex + 1, total)}
          size={isLoaded ? { width, height } : null}
          crop={crop}
          filter={filter}
          onNaturalSize={(size) => setPicture({ url, natural: size })}
          onError={() => setErrorUrl(url)}
        />
      ) : null}
    </div>
  );
});
