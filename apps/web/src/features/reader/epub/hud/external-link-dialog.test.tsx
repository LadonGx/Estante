import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EPUB_LABELS } from '../../../../constants/labels';
import { ExternalLinkDialog } from './external-link-dialog';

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
  cleanup();
  HTMLDialogElement.prototype.showModal = originalShowModal;
  HTMLDialogElement.prototype.close = originalClose;
  vi.restoreAllMocks();
});

describe('ExternalLinkDialog', () => {
  it('stays closed when href is null', () => {
    render(<ExternalLinkDialog href={null} onConfirm={vi.fn()} onCancel={vi.fn()} />);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('displays the parsed host and invokes onConfirm / onCancel without calling window.open', () => {
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);
    const onConfirm = vi.fn();
    const onCancel = vi.fn();

    render(
      <ExternalLinkDialog
        href="https://biblioteca.exemplo.org:8443/capitulos/1?ref=nota#top"
        onConfirm={onConfirm}
        onCancel={onCancel}
      />,
    );

    const dialog = screen.getByRole('dialog', { name: EPUB_LABELS.externalLinkTitle });
    expect(within(dialog).getByText('biblioteca.exemplo.org:8443')).toBeInTheDocument();
    expect(within(dialog).queryByText(/capitulos/)).toBeNull();

    fireEvent.click(within(dialog).getByRole('button', { name: EPUB_LABELS.cancel }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole('button', { name: EPUB_LABELS.openLink }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(openSpy).not.toHaveBeenCalled();
  });

  it('falls back to the raw href when parsing fails or host is empty', () => {
    const { rerender } = render(
      <ExternalLinkDialog href="not a valid url" onConfirm={vi.fn()} onCancel={vi.fn()} />,
    );
    expect(screen.getByText('not a valid url')).toBeInTheDocument();

    rerender(
      <ExternalLinkDialog
        href="mailto:contato@exemplo.org"
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    expect(screen.getByText('mailto:contato@exemplo.org')).toBeInTheDocument();
  });

  it('calls onCancel on Escape and does not bubble clicks to parent tap zones', () => {
    const onCancel = vi.fn();
    const parentClick = vi.fn();

    render(
      <div onClick={parentClick}>
        <ExternalLinkDialog
          href="https://exemplo.org/docs"
          onConfirm={vi.fn()}
          onCancel={onCancel}
        />
      </div>,
    );

    const dialog = screen.getByRole('dialog', { name: EPUB_LABELS.externalLinkTitle });
    fireEvent.click(within(dialog).getByRole('button', { name: EPUB_LABELS.cancel }));
    expect(parentClick).not.toHaveBeenCalled();

    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(onCancel).toHaveBeenCalledTimes(2);
  });
});
