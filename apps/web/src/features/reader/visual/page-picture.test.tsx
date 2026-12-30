import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PagePicture, type PagePictureProps } from './page-picture';

afterEach(cleanup);

const onNaturalSize = vi.fn();
const onError = vi.fn();

function props(overrides: Partial<PagePictureProps> = {}): PagePictureProps {
  onNaturalSize.mockClear();
  onError.mockClear();
  return {
    url: 'blob:page-1',
    alt: 'Página 1 de 3',
    size: { width: 400, height: 600 },
    crop: null,
    onNaturalSize,
    onError,
    ...overrides,
  };
}

function setNaturalSize(image: HTMLElement, width: number, height: number): void {
  Object.defineProperty(image, 'naturalWidth', { configurable: true, value: width });
  Object.defineProperty(image, 'naturalHeight', { configurable: true, value: height });
}

const getImage = (container: HTMLElement) => container.querySelector('img')!;

describe('PagePicture', () => {
  it('fills a box of exactly the given size', () => {
    const { container } = render(<PagePicture {...props()} />);
    const box = container.firstElementChild as HTMLElement;
    const image = screen.getByRole('img', { name: 'Página 1 de 3' });
    expect(box.style.width).toBe('400px');
    expect(box.style.height).toBe('600px');
    expect(image.style.width).toBe('100%');
    expect(image.style.height).toBe('100%');
    expect(image.style.left).toBe('0px');
    expect(image.style.filter).toBe('');
    expect(image.getAttribute('draggable')).toBe('false');
  });

  it('enlarges and moves the image in percentages for the crop', () => {
    const crop = { left: 0.1, top: 0.2, right: 0.1, bottom: 0.05 };
    const { container } = render(<PagePicture {...props({ crop })} />);
    const { style } = getImage(container);
    expect(parseFloat(style.width)).toBeCloseTo(125);
    expect(parseFloat(style.height)).toBeCloseTo(100 / 0.75);
    expect(parseFloat(style.left)).toBeCloseTo(-12.5);
    expect(parseFloat(style.top)).toBeCloseTo((-0.2 / 0.75) * 100);
    expect([style.width, style.height, style.left, style.top].every((v) => v.endsWith('%'))).toBe(
      true,
    );
  });

  it('keeps the same image element when size, crop, filter or hidden change', () => {
    const first = props();
    const { container, rerender } = render(<PagePicture {...first} />);
    const image = getImage(container);

    rerender(
      <PagePicture
        {...first}
        size={{ width: 800, height: 1200 }}
        crop={{ left: 0.1, top: 0, right: 0, bottom: 0 }}
        filter="grayscale(1)"
      />,
    );
    expect(getImage(container)).toBe(image);
    expect(image.style.filter).toBe('grayscale(1)');

    rerender(<PagePicture {...first} hidden />);
    expect(getImage(container)).toBe(image);
  });

  it('leaves the accessibility tree while hidden', () => {
    const { container } = render(<PagePicture {...props({ hidden: true })} />);
    const image = getImage(container);
    expect(screen.queryByRole('img')).toBeNull();
    expect(image.getAttribute('alt')).toBe('');
    expect(image.getAttribute('aria-hidden')).toBe('true');
    expect((container.firstElementChild as HTMLElement).hidden).toBe(true);
  });

  it('takes no size while the size is not known', () => {
    const { container } = render(<PagePicture {...props({ size: null })} />);
    const box = container.firstElementChild as HTMLElement;
    expect(box.getAttribute('style')).toBeNull();
    expect(getImage(container).getAttribute('src')).toBe('blob:page-1');
  });

  it('reports the natural size once per url', () => {
    const first = props();
    const { container, rerender } = render(<PagePicture {...first} />);
    setNaturalSize(getImage(container), 1000, 1500);
    fireEvent.load(getImage(container));
    fireEvent.load(getImage(container));
    expect(onNaturalSize).toHaveBeenCalledTimes(1);
    expect(onNaturalSize).toHaveBeenCalledWith({ width: 1000, height: 1500 });

    rerender(<PagePicture {...first} url="blob:page-2" />);
    setNaturalSize(getImage(container), 900, 600);
    fireEvent.load(getImage(container));
    expect(onNaturalSize).toHaveBeenLastCalledWith({ width: 900, height: 600 });
    expect(onNaturalSize).toHaveBeenCalledTimes(2);
  });

  it('decodes a loaded image, also a hidden one', () => {
    const decode = vi.fn(() => Promise.reject(new Error('gone')));
    const { container } = render(<PagePicture {...props({ hidden: true })} />);
    const image = getImage(container);
    setNaturalSize(image, 10, 10);
    Object.defineProperty(image, 'decode', { value: decode });
    fireEvent.load(image);
    expect(decode).toHaveBeenCalledTimes(1);
  });

  it('leaves a visible image to the browser, which decodes it at the size it paints', () => {
    const decode = vi.fn(() => Promise.resolve());
    const { container } = render(<PagePicture {...props()} />);
    const image = getImage(container);
    setNaturalSize(image, 10, 10);
    Object.defineProperty(image, 'decode', { value: decode });
    fireEvent.load(image);
    expect(decode).not.toHaveBeenCalled();
  });

  it('reports a failed image', () => {
    const { container } = render(<PagePicture {...props()} />);
    fireEvent.error(getImage(container));
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it('treats an image loaded without a size as failed', () => {
    const { container } = render(<PagePicture {...props()} />);
    fireEvent.load(getImage(container));
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onNaturalSize).not.toHaveBeenCalled();
  });
});
