import type { ReactElement } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SHEET_QUERY } from '../../app/use-media-query';
import { EDIT_WORK_LABELS, FEEDBACK_LABELS } from '../../constants/labels';
import { resetDbForTests } from '../../data/db';
import { workRepo } from '../../data/repos';
import { workInput } from '../../data/repos/test-fixtures';
import { ToastProvider } from '../../ui';
import { EditWorkDialog } from './edit-work-dialog';

const originalShowModal = HTMLDialogElement.prototype.showModal;
const originalClose = HTMLDialogElement.prototype.close;

function renderWithToast(ui: ReactElement): ReturnType<typeof render> {
  return render(<ToastProvider>{ui}</ToastProvider>);
}

beforeEach(async () => {
  await resetDbForTests();
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.removeAttribute('open');
  };
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  HTMLDialogElement.prototype.showModal = originalShowModal;
  HTMLDialogElement.prototype.close = originalClose;
});

describe('EditWorkDialog', () => {
  it('marks Salvar as busy without disabling it and ignores repeated clicks while saving', async () => {
    const work = await workRepo.create(workInput({ title: 'Obra Inicial', kind: 'manga' }));
    let resolveUpdate: (() => void) | null = null;
    const originalUpdate = workRepo.update.bind(workRepo);
    const spy = vi.spyOn(workRepo, 'update').mockImplementation(
      (id, patch) =>
        new Promise((resolve, reject) => {
          resolveUpdate = () => {
            void originalUpdate(id, patch).then(resolve, reject);
          };
        }),
    );
    const onClose = vi.fn();

    renderWithToast(<EditWorkDialog open work={work} onClose={onClose} />);

    fireEvent.change(screen.getByLabelText(EDIT_WORK_LABELS.titleField), {
      target: { value: 'Novo Título' },
    });
    const saveButton = screen.getByRole('button', { name: EDIT_WORK_LABELS.save });
    fireEvent.click(saveButton);

    expect(saveButton).toHaveAttribute('aria-busy', 'true');
    expect(saveButton).not.toBeDisabled();
    expect(screen.getByRole('button', { name: EDIT_WORK_LABELS.cancel })).toBeDisabled();

    fireEvent.click(saveButton);
    expect(spy).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveUpdate?.();
    });

    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect((await workRepo.get(work.id))?.title).toBe('Novo Título');
  });

  it('shows editWorkFailed with noSpace on QuotaExceededError, keeps dialog usable, and retries', async () => {
    const work = await workRepo.create(workInput({ title: 'Obra Original', kind: 'comic' }));
    const quotaError = Object.assign(new Error('wrapper'), {
      inner: Object.assign(new Error('quota'), { name: 'QuotaExceededError' }),
    });
    const spy = vi.spyOn(workRepo, 'update').mockRejectedValueOnce(quotaError);
    const onClose = vi.fn();

    renderWithToast(<EditWorkDialog open work={work} onClose={onClose} />);

    const titleInput = screen.getByLabelText(EDIT_WORK_LABELS.titleField);
    fireEvent.change(titleInput, { target: { value: 'Obra Editada' } });
    fireEvent.click(screen.getByRole('button', { name: EDIT_WORK_LABELS.save }));

    expect(await screen.findByText(FEEDBACK_LABELS.editWorkFailed)).toBeInTheDocument();
    expect(screen.getByText(FEEDBACK_LABELS.noSpace)).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    expect(titleInput).toHaveValue('Obra Editada');
    await waitFor(() => expect(titleInput).toBeEnabled());
    expect(screen.getByRole('button', { name: EDIT_WORK_LABELS.save })).not.toHaveAttribute(
      'aria-busy',
      'true',
    );

    fireEvent.click(screen.getByRole('button', { name: FEEDBACK_LABELS.retry }));

    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(screen.queryByText(FEEDBACK_LABELS.editWorkFailed)).not.toBeInTheDocument();
    expect((await workRepo.get(work.id))?.title).toBe('Obra Editada');
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it('dismisses an older edit error toast when a newer edit saves', async () => {
    const work = await workRepo.create(workInput({ title: 'Obra Base', kind: 'book' }));
    vi.spyOn(workRepo, 'update').mockRejectedValueOnce(new Error('tx failed'));
    const onClose = vi.fn();

    renderWithToast(<EditWorkDialog open work={work} onClose={onClose} />);

    const titleInput = screen.getByLabelText(EDIT_WORK_LABELS.titleField);
    fireEvent.change(titleInput, { target: { value: 'Primeira Tentativa' } });
    fireEvent.click(screen.getByRole('button', { name: EDIT_WORK_LABELS.save }));

    expect(await screen.findByText(FEEDBACK_LABELS.editWorkFailed)).toBeInTheDocument();

    fireEvent.change(titleInput, { target: { value: 'Segunda Tentativa' } });
    fireEvent.click(screen.getByRole('button', { name: EDIT_WORK_LABELS.save }));

    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(screen.queryByText(FEEDBACK_LABELS.editWorkFailed)).not.toBeInTheDocument();
    expect((await workRepo.get(work.id))?.title).toBe('Segunda Tentativa');
  });

  it('keeps retry working after the dialog unmounts', async () => {
    const work = await workRepo.create(workInput({ title: 'Obra Antes', kind: 'manga' }));
    const spy = vi.spyOn(workRepo, 'update').mockRejectedValueOnce(new Error('tx failed'));
    const onClose = vi.fn();

    const { rerender } = renderWithToast(<EditWorkDialog open work={work} onClose={onClose} />);

    fireEvent.change(screen.getByLabelText(EDIT_WORK_LABELS.titleField), {
      target: { value: 'Obra Depois' },
    });
    fireEvent.click(screen.getByRole('button', { name: EDIT_WORK_LABELS.save }));

    expect(await screen.findByText(FEEDBACK_LABELS.editWorkFailed)).toBeInTheDocument();

    rerender(
      <ToastProvider>
        <div>Outra tela</div>
      </ToastProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: FEEDBACK_LABELS.retry }));

    await waitFor(async () => {
      expect((await workRepo.get(work.id))?.title).toBe('Obra Depois');
    });
    expect(screen.queryByText(FEEDBACK_LABELS.editWorkFailed)).not.toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it('opens as a sheet under SHEET_QUERY and keeps form, typed text and focus when the media query flips while open', async () => {
    const work = await workRepo.create(workInput({ title: 'Crônicas da Neblina', kind: 'manga' }));
    let matchesSheet = false;
    const listeners = new Set<() => void>();

    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === SHEET_QUERY ? matchesSheet : false,
      media: query,
      addEventListener: (_event: string, listener: () => void) => {
        listeners.add(listener);
      },
      removeEventListener: (_event: string, listener: () => void) => {
        listeners.delete(listener);
      },
    }));

    const onClose = vi.fn();
    const { rerender } = renderWithToast(<EditWorkDialog open work={work} onClose={onClose} />);

    const dialogBefore = screen.getByRole('dialog', { name: EDIT_WORK_LABELS.title });
    expect(dialogBefore.className).toMatch(/dialog/);
    expect(dialogBefore.className).not.toMatch(/sheet/);

    const titleInput = screen.getByLabelText(EDIT_WORK_LABELS.titleField);
    titleInput.focus();
    fireEvent.change(titleInput, { target: { value: 'Título em edição' } });
    expect(titleInput).toHaveFocus();

    // Virtual keyboard opens and flips SHEET_QUERY to true while Editar is open.
    matchesSheet = true;
    act(() => {
      for (const listener of listeners) listener();
    });
    rerender(
      <ToastProvider>
        <EditWorkDialog open work={{ ...work }} onClose={onClose} />
      </ToastProvider>,
    );

    const dialogAfter = screen.getByRole('dialog', { name: EDIT_WORK_LABELS.title });
    expect(dialogAfter).toBe(dialogBefore);
    expect(dialogAfter.className).not.toMatch(/sheet/);
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByLabelText(EDIT_WORK_LABELS.titleField)).toHaveValue('Título em edição');
    expect(screen.getByLabelText(EDIT_WORK_LABELS.titleField)).toHaveFocus();

    // Close and re-open while SHEET_QUERY is true: now opens as a sheet and stays a sheet if it flips back.
    rerender(
      <ToastProvider>
        <EditWorkDialog open={false} work={work} onClose={onClose} />
      </ToastProvider>,
    );
    rerender(
      <ToastProvider>
        <EditWorkDialog open work={work} onClose={onClose} />
      </ToastProvider>,
    );

    const sheetBefore = screen.getByRole('dialog', { name: EDIT_WORK_LABELS.title });
    expect(sheetBefore.className).toMatch(/sheet/);
    const sheetInput = screen.getByLabelText(EDIT_WORK_LABELS.titleField);
    sheetInput.focus();
    fireEvent.change(sheetInput, { target: { value: 'Texto no sheet' } });

    matchesSheet = false;
    act(() => {
      for (const listener of listeners) listener();
    });
    rerender(
      <ToastProvider>
        <EditWorkDialog open work={{ ...work }} onClose={onClose} />
      </ToastProvider>,
    );

    expect(screen.getByRole('dialog', { name: EDIT_WORK_LABELS.title })).toBe(sheetBefore);
    expect(screen.getByLabelText(EDIT_WORK_LABELS.titleField)).toHaveValue('Texto no sheet');
    expect(screen.getByLabelText(EDIT_WORK_LABELS.titleField)).toHaveFocus();
  });

  it('writes only the fields changed by the user so concurrent updates to other fields survive', async () => {
    const work = await workRepo.create(
      workInput({ title: 'Valkíria de Ferro', kind: 'manga', description: null }),
    );
    const updateSpy = vi.spyOn(workRepo, 'update');
    const onClose = vi.fn();

    renderWithToast(<EditWorkDialog open work={work} onClose={onClose} />);

    // Meanwhile, metadata fills the description in storage while the user only renames the work.
    await workRepo.update(work.id, { description: 'Sinopse aplicada enquanto editava.' });
    updateSpy.mockClear();

    fireEvent.change(screen.getByLabelText(EDIT_WORK_LABELS.titleField), {
      target: { value: 'Valkíria de Ferro — Edição Especial' },
    });
    fireEvent.click(screen.getByRole('button', { name: EDIT_WORK_LABELS.save }));

    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(updateSpy).toHaveBeenCalledTimes(1);
    expect(updateSpy).toHaveBeenCalledWith(work.id, {
      title: 'Valkíria de Ferro — Edição Especial',
    });

    const stored = await workRepo.get(work.id);
    expect(stored?.title).toBe('Valkíria de Ferro — Edição Especial');
    expect(stored?.description).toBe('Sinopse aplicada enquanto editava.');
  });
});
