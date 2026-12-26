import { readFileSync } from 'node:fs';
import path from 'node:path';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FEEDBACK_LABELS, READER_ERROR_LABELS, READER_LABELS } from '../../../constants/labels';

const PAGE_FAILED = READER_ERROR_LABELS.pageTitle(7);
import { MAX_CANVAS_PIXELS } from './render-size';

const mocks = vi.hoisted(() => {
  const textLayers: Array<{
    options: { textContentSource: unknown; container: HTMLElement; viewport: unknown };
    render: ReturnType<typeof vi.fn>;
    cancel: ReturnType<typeof vi.fn>;
  }> = [];
  class TextLayer {
    render: ReturnType<typeof vi.fn>;
    cancel: ReturnType<typeof vi.fn>;
    constructor(readonly options: (typeof textLayers)[number]['options']) {
      this.render = vi.fn(() => Promise.resolve());
      this.cancel = vi.fn();
      textLayers.push(this);
    }
  }
  return { textLayers, TextLayer, setLayerDimensions: vi.fn() };
});

vi.mock('pdfjs-dist/legacy/build/pdf.mjs', () => ({
  AnnotationMode: { DISABLE: 0, ENABLE: 1, ENABLE_FORMS: 2, ENABLE_STORAGE: 3 },
  TextLayer: mocks.TextLayer,
  setLayerDimensions: mocks.setLayerDimensions,
}));

import { PdfPageView, type PdfPageViewProps } from './pdf-page-view';

interface FakeRenderTask {
  promise: Promise<void>;
  cancel: ReturnType<typeof vi.fn>;
  reject(error: unknown): void;
}

interface FakePage {
  proxy: PDFPageProxy;
  render: ReturnType<typeof vi.fn>;
  cleanup: ReturnType<typeof vi.fn>;
  streamTextContent: ReturnType<typeof vi.fn>;
  tasks: FakeRenderTask[];
}

function makePage(width = 612, height = 792, rotation = 0, userUnit = 1): FakePage {
  const tasks: FakeRenderTask[] = [];
  const render = vi.fn((params: { canvas: HTMLCanvasElement }) => {
    void params;
    let reject: (error: unknown) => void = () => undefined;
    const promise = new Promise<void>((_resolve, rej) => {
      reject = rej;
    });
    promise.catch(() => undefined);
    const task: FakeRenderTask = { promise, cancel: vi.fn(), reject };
    tasks.push(task);
    return task;
  });
  const cleanup = vi.fn();
  const streamTextContent = vi.fn(() => 'text-stream');
  const page = {
    getViewport: vi.fn(({ scale }: { scale: number }) => ({
      scale,
      rotation,
      userUnit,
      width: width * scale,
      height: height * scale,
    })),
    render,
    cleanup,
    streamTextContent,
  };
  return { proxy: page as unknown as PDFPageProxy, render, cleanup, streamTextContent, tasks };
}

function setDevicePixelRatio(value: number): void {
  Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value });
}

function renderView(
  page: FakePage | Promise<PDFPageProxy>,
  overrides: Partial<PdfPageViewProps> = {},
) {
  const getPage = vi.fn(() => (page instanceof Promise ? page : Promise.resolve(page.proxy)));
  const onPageSize = vi.fn();
  const props: PdfPageViewProps = {
    pageNumber: 7,
    numPages: 300,
    getPage,
    estimatedSize: { width: 300, height: 400 },
    scaleFor: () => 1,
    onPageSize,
    onSkip: vi.fn(),
    ...overrides,
  };
  const view = render(<PdfPageView {...props} />);
  return { ...view, props, getPage, onPageSize };
}

function box(): HTMLElement {
  return screen.getByRole('group');
}

beforeEach(() => {
  mocks.textLayers.length = 0;
  mocks.setLayerDimensions.mockReset();
  setDevicePixelRatio(1);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    {} as unknown as CanvasRenderingContext2D,
  );
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('PdfPageView', () => {
  it('is an accessible group with the page label', () => {
    renderView(makePage());
    expect(box()).toHaveAttribute('aria-label', READER_LABELS.pageAlt(7, 300));
  });

  it('shows the estimated size until the page loads, then the real viewport size', async () => {
    let resolvePage: (page: PDFPageProxy) => void = () => undefined;
    const pending = new Promise<PDFPageProxy>((resolve) => {
      resolvePage = resolve;
    });
    renderView(pending, { scaleFor: (widthAt1) => 1224 / widthAt1 });

    expect(box()).toHaveStyle({ width: '300px', height: '400px' });
    expect(document.querySelector('canvas')).toBeNull();

    await act(async () => {
      resolvePage(makePage().proxy);
      await pending;
    });

    expect(box()).toHaveStyle({ width: '1224px', height: '1584px' });
    expect(document.querySelectorAll('canvas')).toHaveLength(1);
  });

  it('reports the scale-1 size once per loaded page', async () => {
    const page = makePage(595, 842);
    const { onPageSize, rerender, props } = renderView(page);
    await waitFor(() => expect(onPageSize).toHaveBeenCalledTimes(1));
    expect(onPageSize).toHaveBeenCalledWith(7, { width: 595, height: 842 });

    rerender(<PdfPageView {...props} scaleFor={() => 2} />);
    await waitFor(() => expect(box()).toHaveStyle({ width: '1190px' }));
    expect(onPageSize).toHaveBeenCalledTimes(1);
  });

  it('sizes the canvas from canvasSize with dpr 2 and applies the transform', async () => {
    setDevicePixelRatio(2);
    const page = makePage();
    renderView(page);

    await waitFor(() => expect(page.render).toHaveBeenCalledTimes(1));
    const canvas = document.querySelector('canvas')!;
    expect(canvas.width).toBe(1224);
    expect(canvas.height).toBe(1584);
    expect(canvas.style.width).toBe('612px');
    expect(canvas.style.height).toBe('792px');
    const params = page.render.mock.calls[0]![0] as Record<string, unknown>;
    expect(params.canvas).toBe(canvas);
    expect(params.transform).toEqual([2, 0, 0, 2, 0, 0]);
    expect(params.annotationMode).toBe(0);
    expect(params.viewport).toMatchObject({ width: 612, height: 792, scale: 1 });
  });

  it('passes no transform when dpr is 1', async () => {
    const page = makePage();
    renderView(page);

    await waitFor(() => expect(page.render).toHaveBeenCalledTimes(1));
    const params = page.render.mock.calls[0]![0] as Record<string, unknown>;
    expect(params.transform).toBeUndefined();
    expect(document.querySelector('canvas')).toMatchObject({ width: 612, height: 792 });
  });

  it('reduces dpr so the canvas never exceeds the pixel cap', async () => {
    setDevicePixelRatio(2);
    const page = makePage();
    renderView(page, { scaleFor: () => 6 }); // 3672 × 4752 CSS px

    await waitFor(() => expect(page.render).toHaveBeenCalledTimes(1));
    const canvas = document.querySelector('canvas')!;
    expect(canvas.width * canvas.height).toBeLessThanOrEqual(MAX_CANVAS_PIXELS);
    const params = page.render.mock.calls[0]![0] as { transform: number[] };
    expect(params.transform[0]).toBeLessThan(2);
    expect(params.transform[0]).toBe(params.transform[3]);
  });

  it.each([0, 90, 180, 270])(
    'marks the text layer with data-main-rotation for a viewport rotated %s°',
    async (rotation) => {
      // Like the real `setLayerDimensions` (mustRotate = true).
      mocks.setLayerDimensions.mockImplementation(
        (div: HTMLElement, viewport: { rotation: number }) => {
          div.setAttribute('data-main-rotation', String(viewport.rotation));
        },
      );
      // A portrait page with /Rotate: the viewport is the rotated (landscape) box.
      const page = makePage(
        rotation % 180 === 0 ? 612 : 792,
        rotation % 180 === 0 ? 792 : 612,
        rotation,
      );
      renderView(page);

      await waitFor(() => expect(mocks.textLayers).toHaveLength(1));
      const container = mocks.textLayers[0]!.options.container;
      expect(container).toHaveAttribute('data-main-rotation', String(rotation));
      expect(container.className).not.toBe('');
    },
  );

  it('scales the text layer by scale × userUnit (/UserUnit pages)', async () => {
    const page = makePage(612, 792, 0, 2);
    renderView(page, { scaleFor: () => 1.5 });

    await waitFor(() => expect(mocks.textLayers).toHaveLength(1));
    const container = mocks.textLayers[0]!.options.container;
    expect(container.style.getPropertyValue('--total-scale-factor')).toBe('3');
  });

  it('ships the CSS rules that rotate the text layer back over the canvas', () => {
    const css = readFileSync(path.resolve(import.meta.dirname, 'pdf-page-view.module.css'), 'utf8');
    expect(css).toContain(".textLayer[data-main-rotation='90']");
    expect(css).toContain('transform: rotate(90deg) translateY(-100%)');
    expect(css).toContain(".textLayer[data-main-rotation='180']");
    expect(css).toContain('transform: rotate(180deg) translate(-100%, -100%)');
    expect(css).toContain(".textLayer[data-main-rotation='270']");
    expect(css).toContain('transform: rotate(270deg) translateX(-100%)');
    expect(css).toMatch(/\.textLayer \{[^}]*transform-origin: 0 0;/);
  });

  it('builds the text layer with the viewport and sets the layer dimensions', async () => {
    const page = makePage();
    renderView(page);

    await waitFor(() => expect(mocks.textLayers).toHaveLength(1));
    const layer = mocks.textLayers[0]!;
    expect(page.streamTextContent).toHaveBeenCalledTimes(1);
    expect(layer.options.textContentSource).toBe('text-stream');
    expect(layer.options.viewport).toMatchObject({ width: 612, height: 792 });
    expect(box().contains(layer.options.container)).toBe(true);
    expect(layer.options.container.style.getPropertyValue('--total-scale-factor')).toBe('1');
    expect(layer.render).toHaveBeenCalledTimes(1);
    expect(mocks.setLayerDimensions).toHaveBeenCalledWith(
      layer.options.container,
      layer.options.viewport,
    );
  });

  it('cancels both tasks, zeroes and removes the canvas, then cleans the page on unmount', async () => {
    const page = makePage();
    const { unmount } = renderView(page);
    await waitFor(() => expect(mocks.textLayers).toHaveLength(1));
    const canvas = document.querySelector('canvas')!;
    const order: string[] = [];
    page.tasks[0]!.cancel.mockImplementation(() => order.push('render.cancel'));
    mocks.textLayers[0]!.cancel.mockImplementation(() => order.push('text.cancel'));
    page.cleanup.mockImplementation(() => {
      order.push(`cleanup:${canvas.width}x${canvas.height}:${canvas.isConnected}`);
    });

    unmount();

    expect(order).toEqual(['render.cancel', 'text.cancel', 'cleanup:0x0:false']);
    expect(page.cleanup).toHaveBeenCalledTimes(1);
  });

  it('cancels and re-renders on a fresh canvas when the scale changes', async () => {
    const page = makePage();
    const { rerender, props } = renderView(page);
    await waitFor(() => expect(page.render).toHaveBeenCalledTimes(1));
    const firstCanvas = document.querySelector('canvas')!;

    rerender(<PdfPageView {...props} scaleFor={() => 2} />);

    await waitFor(() => expect(page.render).toHaveBeenCalledTimes(2));
    expect(page.tasks[0]!.cancel).toHaveBeenCalledTimes(1);
    expect(mocks.textLayers[0]!.cancel).toHaveBeenCalledTimes(1);
    expect(page.cleanup).toHaveBeenCalledTimes(1);
    expect(firstCanvas.width).toBe(0);
    expect(firstCanvas.height).toBe(0);
    expect(firstCanvas.isConnected).toBe(false);
    const canvases = document.querySelectorAll('canvas');
    expect(canvases).toHaveLength(1);
    expect(canvases[0]).toMatchObject({ width: 1224, height: 1584 });
    expect(mocks.textLayers).toHaveLength(2);
    expect(page.tasks[1]!.cancel).not.toHaveBeenCalled();
  });

  it('does not re-render when the scale stays the same', async () => {
    const page = makePage();
    const { rerender, props } = renderView(page);
    await waitFor(() => expect(page.render).toHaveBeenCalledTimes(1));

    rerender(<PdfPageView {...props} scaleFor={() => 1} onPageSize={vi.fn()} />);

    expect(page.render).toHaveBeenCalledTimes(1);
    expect(page.tasks[0]!.cancel).not.toHaveBeenCalled();
  });

  it('swallows rendering cancellation errors and text layer aborts', async () => {
    const page = makePage();
    renderView(page);
    await waitFor(() => expect(mocks.textLayers).toHaveLength(1));
    mocks.textLayers[0]!.render.mockRejectedValue(
      Object.assign(new Error('aborted'), { name: 'AbortException' }),
    );

    await act(async () => {
      page.tasks[0]!.reject(
        Object.assign(new Error('Rendering cancelled'), { name: 'RenderingCancelledException' }),
      );
      await Promise.resolve();
    });

    expect(screen.queryByText(PAGE_FAILED)).toBeNull();
  });

  it('ignores a render error that arrives after unmount', async () => {
    const page = makePage();
    const { unmount } = renderView(page);
    await waitFor(() => expect(page.render).toHaveBeenCalledTimes(1));
    unmount();

    await act(async () => {
      page.tasks[0]!.reject(new Error('late failure'));
      await Promise.resolve();
    });

    expect(screen.queryByText(PAGE_FAILED)).toBeNull();
  });

  it('shows the failure message when rendering fails', async () => {
    const page = makePage();
    renderView(page);
    await waitFor(() => expect(page.render).toHaveBeenCalledTimes(1));

    await act(async () => {
      page.tasks[0]!.reject(new Error('Invalid image'));
      await Promise.resolve();
    });

    expect(screen.getByText(PAGE_FAILED)).toBeInTheDocument();
  });

  it('shows the failure message when the page cannot be loaded', async () => {
    renderView(Promise.reject(new Error('bad page')));

    expect(await screen.findByText(PAGE_FAILED)).toBeInTheDocument();
    expect(box()).toHaveStyle({ width: '300px', height: '400px' });
  });

  it('retries a failed page after a zoom change', async () => {
    const page = makePage();
    const { rerender, props } = renderView(page);
    await waitFor(() => expect(page.render).toHaveBeenCalledTimes(1));
    await act(async () => {
      page.tasks[0]!.reject(new Error('Invalid image'));
      await Promise.resolve();
    });
    expect(screen.getByText(PAGE_FAILED)).toBeInTheDocument();

    rerender(<PdfPageView {...props} scaleFor={() => 2} />);

    await waitFor(() => expect(page.render).toHaveBeenCalledTimes(2));
    expect(screen.queryByText(PAGE_FAILED)).toBeNull();
  });

  it('"Tentar de novo" loads only that page again', async () => {
    const page = makePage();
    const getPage = vi
      .fn<PdfPageViewProps['getPage']>()
      .mockRejectedValueOnce(new Error('bad page'))
      .mockResolvedValue(page.proxy);
    renderView(page, { getPage });

    fireEvent.click(await screen.findByRole('button', { name: FEEDBACK_LABELS.retry }));

    await waitFor(() => expect(page.render).toHaveBeenCalledTimes(1));
    expect(getPage.mock.calls).toEqual([[7], [7]]);
    expect(screen.queryByText(PAGE_FAILED)).toBeNull();
  });

  it('"Pular página" reports the page that failed', async () => {
    const onSkip = vi.fn();
    renderView(Promise.reject(new Error('bad page')), { onSkip });

    fireEvent.click(await screen.findByRole('button', { name: READER_ERROR_LABELS.skipPage }));

    expect(onSkip.mock.calls).toEqual([[7]]);
  });
});
