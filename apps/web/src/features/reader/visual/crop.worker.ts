import { detectCrop } from './crop-detect';
import type { CropRequest, CropResponse } from './crop-service';

/** Longest side of the copy the margins are looked for in. */
const REDUCED_SIDE = 400;

// The web tsconfig has only the DOM lib, so the dedicated-worker scope is typed locally.
interface CropWorkerScope {
  onmessage: ((event: MessageEvent<CropRequest>) => void) | null;
  postMessage(message: CropResponse): void;
}

const scope = self as unknown as CropWorkerScope;

async function cropOf(blob: Blob): Promise<CropResponse> {
  const bitmaps: ImageBitmap[] = [];
  try {
    const full = await createImageBitmap(blob);
    bitmaps.push(full);
    const scale = Math.min(1, REDUCED_SIDE / Math.max(full.width, full.height));
    const width = Math.max(1, Math.round(full.width * scale));
    const height = Math.max(1, Math.round(full.height * scale));

    // A browser without the resize options gives the full bitmap back, which `drawImage` reduces.
    const reduced = await createImageBitmap(full, {
      resizeWidth: width,
      resizeHeight: height,
      resizeQuality: 'high',
    });
    bitmaps.push(reduced);

    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (context === null) return { ok: false };
    // A transparent margin reads as white.
    context.fillStyle = 'white';
    context.fillRect(0, 0, width, height);
    context.imageSmoothingQuality = 'high';
    context.drawImage(reduced, 0, 0, width, height);
    const { data } = context.getImageData(0, 0, width, height);
    return { ok: true, crop: detectCrop(data, width, height) };
  } catch {
    return { ok: false };
  } finally {
    for (const bitmap of bitmaps) bitmap.close();
  }
}

scope.onmessage = (event) => {
  void cropOf(event.data.blob).then((response) => scope.postMessage(response));
};
