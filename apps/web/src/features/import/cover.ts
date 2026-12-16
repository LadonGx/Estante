/** Target thumbnail width in CSS pixels. Smaller images are never upscaled. */
export const THUMBNAIL_WIDTH = 400;

const JPEG_QUALITY = 0.85;

/**
 * Makes the cover thumbnail (~400 px wide) for the library. Works in the worker and on the main
 * thread (`createImageBitmap` + `OffscreenCanvas`). Encodes WebP, or JPEG where the browser cannot
 * encode WebP (Safari returns PNG for an unsupported type). Never throws: any failure (unsupported
 * image, no `OffscreenCanvas`) returns `null`, and the UI shows the title-initials placeholder.
 */
export async function makeThumbnail(source: ImageBitmapSource): Promise<Blob | null> {
  let bitmap: ImageBitmap | undefined;
  try {
    bitmap = await createImageBitmap(source);
    if (bitmap.width === 0 || bitmap.height === 0) return null;
    const width = Math.min(THUMBNAIL_WIDTH, bitmap.width);
    const height = Math.max(1, Math.round((bitmap.height * width) / bitmap.width));

    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext('2d');
    if (!context) return null;
    context.imageSmoothingQuality = 'high';
    context.drawImage(bitmap, 0, 0, width, height);

    const webp = await canvas.convertToBlob({ type: 'image/webp' });
    if (webp.type === 'image/webp') return webp;
    return await canvas.convertToBlob({ type: 'image/jpeg', quality: JPEG_QUALITY });
  } catch {
    return null;
  } finally {
    bitmap?.close();
  }
}
