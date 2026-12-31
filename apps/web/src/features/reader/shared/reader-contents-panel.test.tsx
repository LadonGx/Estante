import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { READER_CONTROLS_LABELS } from '../../../constants/labels';
import {
  ReaderContentsPanel,
  type ContentsNode,
  type ReaderContentsPanelProps,
} from './reader-contents-panel';

const NODES: ContentsNode[] = [
  { id: 'a', label: 'Prólogo', start: 0, children: [] },
  {
    id: 'b',
    label: 'Parte um',
    disabled: true,
    disabledHint: 'Sem destino',
    children: [{ id: 'b1', label: 'O farol', start: 12, children: [] }],
  },
];

function renderPanel(overrides: Partial<ReaderContentsPanelProps> = {}) {
  const props: ReaderContentsPanelProps = {
    open: true,
    layout: 'desktop',
    workTitle: 'A Maré de Vidro',
    nodes: NODES,
    currentId: 'b1',
    onSelect: vi.fn(),
    onClose: vi.fn(),
    ...overrides,
  };
  return { ...render(<ReaderContentsPanel {...props} />), props };
}

const entry = (label: string) => screen.getByRole('button', { name: new RegExp(label) });

const originalShowModal = HTMLDialogElement.prototype.showModal;
const originalClose = HTMLDialogElement.prototype.close;

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.removeAttribute('open');
  };
});

afterEach(() => {
  HTMLDialogElement.prototype.showModal = originalShowModal;
  HTMLDialogElement.prototype.close = originalClose;
  vi.restoreAllMocks();
});

describe('ReaderContentsPanel', () => {
  it('is a titled drawer on desktop with nested lists and the current entry marked', () => {
    renderPanel();

    expect(screen.getByRole('dialog', { name: READER_CONTROLS_LABELS.contents })).toHaveTextContent(
      'A Maré de Vidro',
    );
    expect(entry('O farol').closest('ul')?.parentElement?.closest('ul')).not.toBeNull();
    expect(entry('O farol')).toHaveAttribute('aria-current', 'true');
    expect(entry('O farol')).toHaveAccessibleName(new RegExp(READER_CONTROLS_LABELS.currentEntry));
    expect(entry('Prólogo')).not.toHaveAttribute('aria-current');
  });

  it('shows the percent and reads it in full', () => {
    renderPanel();

    expect(screen.getByText(READER_CONTROLS_LABELS.entryStart(12))).toHaveAttribute(
      'aria-hidden',
      'true',
    );
    expect(entry('O farol')).toHaveAccessibleName(
      new RegExp(READER_CONTROLS_LABELS.entryStartFull(12)),
    );
  });

  it('keeps the children of a disabled entry and says why it is disabled', () => {
    const { props } = renderPanel();

    expect(entry('Parte um')).toBeDisabled();
    expect(entry('Parte um')).toHaveAttribute('title', 'Sem destino');
    expect(entry('Parte um')).toHaveAccessibleName(/Sem destino/);
    fireEvent.click(entry('Parte um'));
    expect(props.onSelect).not.toHaveBeenCalled();
    expect(entry('O farol')).toBeEnabled();
  });

  it('chooses an entry and closes', () => {
    const { props } = renderPanel();

    fireEvent.click(entry('Prólogo'));

    expect(props.onSelect).toHaveBeenCalledExactlyOnceWith('a');
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it('brings the current entry into view inside the panel only', () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    let frame: FrameRequestCallback = () => undefined;
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      frame = callback;
      return 1;
    });
    const { container } = renderPanel();
    const body = container.querySelector<HTMLElement>('[data-panel-body]')!;
    body.style.overflowY = 'auto';
    Object.defineProperty(body, 'clientHeight', { configurable: true, value: 100 });
    Object.defineProperty(body, 'scrollHeight', { configurable: true, value: 500 });
    vi.spyOn(entry('O farol'), 'getBoundingClientRect').mockReturnValue({
      top: 300,
      height: 44,
    } as DOMRect);

    frame(0);

    expect(body.scrollTop).toBe(272);
    expect(scrollIntoView).not.toHaveBeenCalled();
    Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
  });

  it('is a sheet elsewhere, and nothing while closed on desktop', () => {
    const { unmount } = renderPanel({ layout: 'phone' });
    expect(document.querySelector('dialog')).toHaveTextContent('Prólogo');
    unmount();

    const { container } = renderPanel({ open: false });
    expect(container).toBeEmptyDOMElement();
  });
});
