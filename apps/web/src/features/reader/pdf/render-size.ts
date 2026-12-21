/** iOS Safari's canvas limit: 4096 × 4096 pixels. */
export const MAX_CANVAS_PIXELS = 16_777_216;

const MAX_DPR = 2;

export interface CanvasSize {
  width: number;
  height: number;
  dpr: number;
}

function floorToCap(width: number, height: number, dpr: number): CanvasSize {
  return {
    width: Math.max(1, Math.floor(width * dpr)),
    height: Math.max(1, Math.floor(height * dpr)),
    dpr,
  };
}

/**
 * Pixel size of the canvas backing a page viewport (CSS px): the device pixel ratio capped at 2,
 * reduced further so `width × height` never exceeds `MAX_CANVAS_PIXELS`.
 */
export function canvasSize(
  viewport: { width: number; height: number },
  devicePixelRatio: number,
): CanvasSize {
  const requested =
    Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
  let dpr = Math.min(requested, MAX_DPR);

  const cssPixels = viewport.width * viewport.height;
  if (cssPixels * dpr * dpr > MAX_CANVAS_PIXELS) {
    dpr = Math.sqrt(MAX_CANVAS_PIXELS / cssPixels);
  }

  let size = floorToCap(viewport.width, viewport.height, dpr);
  // Flooring only shrinks, but float error in the sqrt can leave a pixel or two over the cap.
  for (let i = 0; i < 64 && size.width * size.height > MAX_CANVAS_PIXELS; i += 1) {
    dpr *= 0.9999;
    size = floorToCap(viewport.width, viewport.height, dpr);
  }
  return size;
}
