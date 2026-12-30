import { memo, useLayoutEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { READER_LABELS } from '../../../constants/labels';
import { PageFailed } from '../reader-error';
import { useReaderSettled } from '../reader-shell';
import { PagePicture } from './page-picture';
import type { Size } from './page-size';
import type { PageReport } from './paged-reports';
import styles from './paged-stage.module.css';
import type { PageSource } from './types';
import { usePageImage } from './use-page-image';

export interface PagedPageProps {
  source: PageSource;
  pageIndex: number;
  total: number;
  /** On screen; otherwise loaded and waiting. */
  visible: boolean;
  /** `null` while the natural size is not known. */
  size: Size | null;
  /** The room a failed page takes. */
  box: Size;
  filter?: string;
  cropBorders: boolean;
  /** This page alone ends the loading screen of the route, as soon as it has its bytes. */
  settles?: boolean;
  onReport(pageIndex: number, report: PageReport | null): void;
  onSkip(): void;
}

function sameSize(a: Size | null, b: Size | null): boolean {
  if (a === null || b === null) return a === b;
  return a.width === b.width && a.height === b.height;
}

/** The sizes are computed on every render of the view: compared by value. */
function sameProps(previous: PagedPageProps, next: PagedPageProps): boolean {
  return (Object.keys(next) as (keyof PagedPageProps)[]).every((key) =>
    key === 'size' || key === 'box'
      ? sameSize(previous[key], next[key])
      : Object.is(previous[key], next[key]),
  );
}

/** One page of the window: its image, or the failed card. */
export const PagedPage = memo(function PagedPage({
  source,
  pageIndex,
  total,
  visible,
  size,
  box,
  filter,
  cropBorders,
  settles = false,
  onReport,
  onSkip,
}: PagedPageProps): ReactElement {
  const [attempt, setAttempt] = useState(0);
  const { url, failed, crop } = usePageImage(source, pageIndex, true, attempt, cropBorders);
  const [picture, setPicture] = useState<{ url: string; natural: Size } | null>(null);
  const [brokenUrl, setBrokenUrl] = useState<string | null>(null);
  const broken = failed || (url !== null && brokenUrl === url);
  const natural = picture !== null && picture.url === url ? picture.natural : null;
  useReaderSettled(settles && (broken || url !== null));

  useLayoutEffect(() => {
    if (broken) onReport(pageIndex, { failed: true });
    else if (natural !== null) onReport(pageIndex, { failed: false, natural, crop });
    else onReport(pageIndex, null);
  }, [broken, natural, crop, pageIndex, onReport]);

  useLayoutEffect(() => () => onReport(pageIndex, null), [pageIndex, onReport]);

  return (
    <div className={styles.slot} data-page={pageIndex} data-shown={visible}>
      {broken ? (
        visible ? (
          <div className={styles.failed} style={{ width: box.width, minHeight: box.height }}>
            <PageFailed
              pageNumber={pageIndex + 1}
              onRetry={() => setAttempt((current) => current + 1)}
              onSkip={onSkip}
            />
          </div>
        ) : null
      ) : url !== null ? (
        <PagePicture
          url={url}
          alt={READER_LABELS.pageAlt(pageIndex + 1, total)}
          size={natural === null ? null : size}
          crop={crop}
          filter={filter}
          hidden={!visible}
          onNaturalSize={(next) => setPicture({ url, natural: next })}
          onError={() => setBrokenUrl(url)}
        />
      ) : null}
    </div>
  );
}, sameProps);
