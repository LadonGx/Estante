import { useRef } from 'react';
import type { CSSProperties, ReactElement, SyntheticEvent } from 'react';
import type { CropRect, Size } from './page-size';
import styles from './page-picture.module.css';

export interface PagePictureProps {
  url: string;
  alt: string;
  /** `null`: the size is not known yet. The image loads without being seen and without taking space. */
  size: Size | null;
  crop: CropRect | null;
  /** CSS filter of the image. */
  filter?: string;
  /** Loaded and decoded, but not on screen. */
  hidden?: boolean;
  className?: string;
  /** Once per url, when it loaded. */
  onNaturalSize(size: Size): void;
  onError(): void;
}

/** The image inside the box: enlarged and moved so that only the kept part shows. */
function cropStyle(crop: CropRect | null): CSSProperties {
  if (crop === null) return { left: 0, top: 0, width: '100%', height: '100%' };
  const keptWidth = 1 - crop.left - crop.right;
  const keptHeight = 1 - crop.top - crop.bottom;
  return {
    left: `${(-crop.left / keptWidth) * 100}%`,
    top: `${(-crop.top / keptHeight) * 100}%`,
    width: `${100 / keptWidth}%`,
    height: `${100 / keptHeight}%`,
  };
}

/** The image of one page, with its crop and filter. */
export function PagePicture({
  url,
  alt,
  size,
  crop,
  filter,
  hidden = false,
  className,
  onNaturalSize,
  onError,
}: PagePictureProps): ReactElement {
  const reportedUrlRef = useRef<string | null>(null);

  const handleLoad = (event: SyntheticEvent<HTMLImageElement>): void => {
    const image = event.currentTarget;
    // A hidden image is fetched but not decoded: ask for it, so that turning to it is immediate. A
    // visible one is left to the browser, which decodes it at the size it paints.
    if (hidden) image.decode?.().catch(() => undefined);
    if (reportedUrlRef.current === url) return;
    reportedUrlRef.current = url;
    // Loaded without a size cannot be shown: a failed page, not an endless wait.
    if (image.naturalWidth > 0 && image.naturalHeight > 0) {
      onNaturalSize({ width: image.naturalWidth, height: image.naturalHeight });
    } else {
      onError();
    }
  };

  const boxClassName = [styles.box, size === null ? styles.unsized : undefined, className]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      className={boxClassName}
      style={size === null ? undefined : { width: size.width, height: size.height }}
      hidden={hidden}
    >
      <img
        key={url}
        src={url}
        alt={hidden ? '' : alt}
        aria-hidden={hidden || undefined}
        className={styles.image}
        style={{ ...cropStyle(crop), filter }}
        draggable={false}
        onLoad={handleLoad}
        onError={onError}
      />
    </div>
  );
}
