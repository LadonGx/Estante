import type { ReactElement } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { categorySchema, newId } from '@estante/shared';
import { CATEGORY_LABELS, CONFIRM_LABELS, FEEDBACK_LABELS } from '../../constants/labels';
import { db, resetDbForTests } from '../../data/db';
import { categoryRepo, useLibrarySnapshot, workCategoryRepo, workRepo } from '../../data/repos';
import { workInput } from '../../data/repos/test-fixtures';
import { ToastProvider } from '../../ui';
import { ManageCategoriesDialog } from './manage-categories-dialog';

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
  vi.restoreAllMocks();
  HTMLDialogElement.prototype.showModal = originalShowModal;
  HTMLDialogElement.prototype.close = originalClose;
});

function LiveDialogHarness({ onClose = vi.fn() }: { onClose?: () => void }) {
  const snapshot = useLibrarySnapshot();
  if (!snapshot) return null;
  return <ManageCategoriesDialog open onClose={onClose} categories={snapshot.categories} />;
}

describe('ManageCategoriesDialog', () => {
  it('shows empty state when there are no categories and creates a valid category', async () => {
    renderWithToast(<LiveDialogHarness />);
    await screen.findByRole('dialog', { name: CATEGORY_LABELS.dialogTitle });
    expect(screen.getByText(CATEGORY_LABELS.empty)).toBeInTheDocument();

    const input = screen.getByLabelText(CATEGORY_LABELS.newPlaceholder);
    fireEvent.change(input, { target: { value: '  Favoritos  ' } });
    fireEvent.click(screen.getByRole('button', { name: CATEGORY_LABELS.add }));

    expect(await screen.findByText('Favoritos')).toBeInTheDocument();
    expect(input).toHaveValue('');

    const stored = await categoryRepo.listOrdered();
    expect(stored.map((category) => category.name)).toEqual(['Favoritos']);
  });

  it('rejects empty, duplicate (case/accent-insensitive), reserved, and too-long names without writing', async () => {
    await categoryRepo.create('mangá');

    renderWithToast(<LiveDialogHarness />);
    await screen.findByRole('dialog', { name: CATEGORY_LABELS.dialogTitle });
    expect(screen.getByText('mangá')).toBeInTheDocument();

    const input = screen.getByLabelText(CATEGORY_LABELS.newPlaceholder);
    const addButton = screen.getByRole('button', { name: CATEGORY_LABELS.add });

    // Empty
    fireEvent.change(input, { target: { value: '   ' } });
    fireEvent.click(addButton);
    expect(screen.getByRole('alert')).toHaveTextContent(CATEGORY_LABELS.errors.empty);

    // Duplicate (case + accent insensitive)
    fireEvent.change(input, { target: { value: 'Manga' } });
    fireEvent.click(addButton);
    expect(screen.getByRole('alert')).toHaveTextContent(CATEGORY_LABELS.errors.duplicate);

    // Reserved fixed tab name
    fireEvent.change(input, { target: { value: 'Todos' } });
    fireEvent.click(addButton);
    expect(screen.getByRole('alert')).toHaveTextContent(CATEGORY_LABELS.errors.reserved);

    // Too long (> 40 characters)
    fireEvent.change(input, { target: { value: 'a'.repeat(41) } });
    fireEvent.click(addButton);
    expect(screen.getByRole('alert')).toHaveTextContent(CATEGORY_LABELS.errors['too-long']);

    const stored = await categoryRepo.listOrdered();
    expect(stored.map((category) => category.name)).toEqual(['mangá']);
  });

  it('shows inline error if the repository throws CategoryNameError on stale UI state', async () => {
    await categoryRepo.create('mangá');

    // Render with stale empty categories prop so pre-check passes and repo enforces uniqueness.
    renderWithToast(<ManageCategoriesDialog open onClose={vi.fn()} categories={[]} />);

    const input = screen.getByLabelText(CATEGORY_LABELS.newPlaceholder);
    fireEvent.change(input, { target: { value: 'Manga' } });
    fireEvent.click(screen.getByRole('button', { name: CATEGORY_LABELS.add }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(CATEGORY_LABELS.errors.duplicate);
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAttribute('aria-describedby', alert.id);
    expect(screen.queryByText(FEEDBACK_LABELS.manageCategoriesFailed)).not.toBeInTheDocument();
  });

  it('renames inline with Enter and cancels inline edit with Escape without closing the dialog', async () => {
    await categoryRepo.create('Aventura');
    const onClose = vi.fn();

    renderWithToast(<LiveDialogHarness onClose={onClose} />);
    await screen.findByRole('dialog', { name: CATEGORY_LABELS.dialogTitle });
    expect(screen.getByText('Aventura')).toBeInTheDocument();

    // Open edit and cancel with Escape
    fireEvent.click(screen.getByRole('button', { name: CATEGORY_LABELS.rename }));
    const editInput = screen.getByLabelText(CATEGORY_LABELS.rename);
    fireEvent.change(editInput, { target: { value: 'Mudança Cancelada' } });
    fireEvent.keyDown(editInput, { key: 'Escape' });

    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByText('Aventura')).toBeInTheDocument();
    expect((await categoryRepo.listOrdered()).map((c) => c.name)).toEqual(['Aventura']);

    // Open edit and save with Enter
    fireEvent.click(screen.getByRole('button', { name: CATEGORY_LABELS.rename }));
    const editInputAgain = screen.getByLabelText(CATEGORY_LABELS.rename);
    fireEvent.change(editInputAgain, { target: { value: 'Ficção' } });
    fireEvent.keyDown(editInputAgain, { key: 'Enter' });

    expect(await screen.findByText('Ficção')).toBeInTheDocument();
    expect((await categoryRepo.listOrdered()).map((c) => c.name)).toEqual(['Ficção']);
  });

  it('rejects invalid rename without writing and allows renaming a category to a new casing of its own name', async () => {
    await categoryRepo.create('Aventura');
    await categoryRepo.create('Ficção');

    renderWithToast(<LiveDialogHarness />);
    await screen.findByRole('dialog', { name: CATEGORY_LABELS.dialogTitle });
    expect(screen.getByText('Aventura')).toBeInTheDocument();

    const renameButtons = screen.getAllByRole('button', { name: CATEGORY_LABELS.rename });
    fireEvent.click(renameButtons[0]!);
    const editInput = screen.getByLabelText(CATEGORY_LABELS.rename);

    // Duplicate of another category
    fireEvent.change(editInput, { target: { value: 'ficcao' } });
    fireEvent.keyDown(editInput, { key: 'Enter' });
    expect(screen.getByRole('alert')).toHaveTextContent(CATEGORY_LABELS.errors.duplicate);
    expect((await categoryRepo.listOrdered()).map((c) => c.name)).toEqual(['Aventura', 'Ficção']);

    // Same category with different casing is allowed via ignoreId
    fireEvent.change(editInput, { target: { value: 'aventura' } });
    fireEvent.keyDown(editInput, { key: 'Enter' });
    expect(await screen.findByText('aventura')).toBeInTheDocument();
    expect((await categoryRepo.listOrdered()).map((c) => c.name)).toEqual(['aventura', 'Ficção']);
  });

  it('saves an unchanged rename of an old "Documentos" category without an error', async () => {
    // Saved before the name belonged to a fixed pill: it cannot be created today.
    await db.categories.add(
      categorySchema.parse({
        id: newId(),
        ownerId: null,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
        deletedAt: null,
        name: 'Documentos',
        sortIndex: 0,
      }),
    );
    renderWithToast(<LiveDialogHarness />);

    fireEvent.click(await screen.findByRole('button', { name: CATEGORY_LABELS.rename }));
    const input = screen.getByRole('textbox', { name: CATEGORY_LABELS.rename });
    fireEvent.keyDown(input, { key: 'Enter' });

    await waitFor(() => {
      expect(
        screen.queryByRole('textbox', { name: CATEGORY_LABELS.rename }),
      ).not.toBeInTheDocument();
    });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect((await categoryRepo.listOrdered()).map((row) => row.name)).toEqual(['Documentos']);
  });

  it('reorders categories with ↑ / ↓ buttons and disables buttons at the ends', async () => {
    await categoryRepo.create('Alpha');
    await categoryRepo.create('Beta');
    await categoryRepo.create('Gamma');

    renderWithToast(<LiveDialogHarness />);
    await screen.findByRole('dialog', { name: CATEGORY_LABELS.dialogTitle });
    expect(screen.getByText('Alpha')).toBeInTheDocument();

    const upButtons = screen.getAllByRole('button', { name: CATEGORY_LABELS.moveUp });
    const downButtons = screen.getAllByRole('button', { name: CATEGORY_LABELS.moveDown });

    expect(upButtons[0]).toBeDisabled();
    expect(upButtons[1]).not.toBeDisabled();
    expect(downButtons[2]).toBeDisabled();
    expect(downButtons[0]).not.toBeDisabled();

    // Move Alpha down -> [Beta, Alpha, Gamma]
    fireEvent.click(downButtons[0]!);
    await waitFor(async () => {
      const ordered = await categoryRepo.listOrdered();
      expect(ordered.map((c) => c.name)).toEqual(['Beta', 'Alpha', 'Gamma']);
    });
    // The dialog re-renders from its live query a tick later: wait for the new order on screen
    // before clicking again, or the click lands on the stale row.
    await waitFor(() => {
      const beta = screen.getByText('Beta');
      const alpha = screen.getByText('Alpha');
      expect(beta.compareDocumentPosition(alpha) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    // Move Gamma up -> [Beta, Gamma, Alpha]
    const updatedUpButtons = screen.getAllByRole('button', { name: CATEGORY_LABELS.moveUp });
    fireEvent.click(updatedUpButtons[2]!);
    await waitFor(async () => {
      const ordered = await categoryRepo.listOrdered();
      expect(ordered.map((c) => c.name)).toEqual(['Beta', 'Gamma', 'Alpha']);
    });
  });

  it('requires confirmation before deleting a category and removes its links on confirm', async () => {
    const category = await categoryRepo.create('Temporária');
    const work = await workRepo.create(workInput({ title: 'Obra Exemplo' }));
    await workCategoryRepo.setCategoriesForWork(work.id, [category.id]);

    renderWithToast(<LiveDialogHarness />);
    await screen.findByRole('dialog', { name: CATEGORY_LABELS.dialogTitle });
    expect(screen.getByText('Temporária')).toBeInTheDocument();

    // Start delete, then cancel
    fireEvent.click(screen.getByRole('button', { name: CATEGORY_LABELS.delete }));
    expect(screen.getByText(CONFIRM_LABELS.deleteCategory('Temporária'))).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: CONFIRM_LABELS.cancel }));
    expect(screen.getByText('Temporária')).toBeInTheDocument();
    expect(await categoryRepo.listOrdered()).toHaveLength(1);

    // Start delete, then confirm
    fireEvent.click(screen.getByRole('button', { name: CATEGORY_LABELS.delete }));
    fireEvent.click(screen.getByRole('button', { name: CONFIRM_LABELS.confirm }));

    expect(await screen.findByText(CATEGORY_LABELS.empty)).toBeInTheDocument();
    expect(await categoryRepo.listOrdered()).toEqual([]);
    expect(await workCategoryRepo.listByWork(work.id)).toEqual([]);
    expect(await workRepo.get(work.id)).not.toBeUndefined();
  });

  it('shows a retryable error toast when create fails and succeeds on retry', async () => {
    const quotaError = Object.assign(new Error('wrapper'), {
      inner: Object.assign(new Error('quota'), { name: 'QuotaExceededError' }),
    });
    const spy = vi.spyOn(categoryRepo, 'create').mockRejectedValueOnce(quotaError);

    renderWithToast(<LiveDialogHarness />);
    await screen.findByRole('dialog', { name: CATEGORY_LABELS.dialogTitle });

    const input = screen.getByLabelText(CATEGORY_LABELS.newPlaceholder);
    fireEvent.change(input, { target: { value: 'Favoritos' } });
    fireEvent.click(screen.getByRole('button', { name: CATEGORY_LABELS.add }));

    expect(await screen.findByText(FEEDBACK_LABELS.manageCategoriesFailed)).toBeInTheDocument();
    expect(screen.getByText(FEEDBACK_LABELS.noSpace)).toBeInTheDocument();
    expect(input).toHaveValue('Favoritos');
    expect(input).not.toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: FEEDBACK_LABELS.retry }));

    expect(await screen.findByText('Favoritos')).toBeInTheDocument();
    expect(screen.queryByText(FEEDBACK_LABELS.manageCategoriesFailed)).not.toBeInTheDocument();
    expect(input).toHaveValue('');
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it('dismisses a previous create error toast when a new category is saved', async () => {
    vi.spyOn(categoryRepo, 'create').mockRejectedValueOnce(new Error('tx failed'));

    renderWithToast(<LiveDialogHarness />);
    await screen.findByRole('dialog', { name: CATEGORY_LABELS.dialogTitle });

    const input = screen.getByLabelText(CATEGORY_LABELS.newPlaceholder);
    fireEvent.change(input, { target: { value: 'Primeira' } });
    fireEvent.click(screen.getByRole('button', { name: CATEGORY_LABELS.add }));

    expect(await screen.findByText(FEEDBACK_LABELS.manageCategoriesFailed)).toBeInTheDocument();

    fireEvent.change(input, { target: { value: 'Segunda' } });
    fireEvent.click(screen.getByRole('button', { name: CATEGORY_LABELS.add }));

    expect(await screen.findByText('Segunda')).toBeInTheDocument();
    expect(screen.queryByText(FEEDBACK_LABELS.manageCategoriesFailed)).not.toBeInTheDocument();
    expect((await categoryRepo.listOrdered()).map((category) => category.name)).toEqual([
      'Segunda',
    ]);
  });

  it('shows a retryable error toast when rename fails and keeps CategoryNameError inline', async () => {
    const existing = await categoryRepo.create('Aventura');
    await categoryRepo.create('Ficção');

    // Render with stale list containing only Aventura so client pre-check passes for duplicate.
    renderWithToast(<ManageCategoriesDialog open onClose={vi.fn()} categories={[existing]} />);

    fireEvent.click(screen.getByRole('button', { name: CATEGORY_LABELS.rename }));
    const editInput = screen.getByLabelText(CATEGORY_LABELS.rename);
    fireEvent.change(editInput, { target: { value: 'Ficção' } });
    fireEvent.click(screen.getByRole('button', { name: CATEGORY_LABELS.save }));

    const fieldAlert = await screen.findByRole('alert');
    expect(fieldAlert).toHaveTextContent(CATEGORY_LABELS.errors.duplicate);
    expect(editInput).toHaveAttribute('aria-invalid', 'true');
    expect(editInput).toHaveAttribute('aria-describedby', fieldAlert.id);
    expect(screen.queryByText(FEEDBACK_LABELS.manageCategoriesFailed)).not.toBeInTheDocument();

    const spy = vi.spyOn(categoryRepo, 'rename').mockRejectedValueOnce(new Error('tx failed'));
    fireEvent.change(editInput, { target: { value: 'Fantasia' } });
    fireEvent.click(screen.getByRole('button', { name: CATEGORY_LABELS.save }));

    expect(await screen.findByText(FEEDBACK_LABELS.manageCategoriesFailed)).toBeInTheDocument();
    expect(screen.getByLabelText(CATEGORY_LABELS.rename)).toHaveValue('Fantasia');

    fireEvent.click(screen.getByRole('button', { name: FEEDBACK_LABELS.retry }));

    await waitFor(async () => {
      expect((await categoryRepo.listOrdered()).map((c) => c.name)).toEqual(['Fantasia', 'Ficção']);
    });
    expect(screen.queryByText(FEEDBACK_LABELS.manageCategoriesFailed)).not.toBeInTheDocument();
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it('shows a retryable error toast when reorder fails and succeeds on retry', async () => {
    await categoryRepo.create('Alpha');
    await categoryRepo.create('Beta');
    const spy = vi.spyOn(categoryRepo, 'reorder').mockRejectedValueOnce(new Error('tx failed'));

    renderWithToast(<LiveDialogHarness />);
    await screen.findByRole('dialog', { name: CATEGORY_LABELS.dialogTitle });
    expect(screen.getByText('Alpha')).toBeInTheDocument();

    const downButtons = screen.getAllByRole('button', { name: CATEGORY_LABELS.moveDown });
    fireEvent.click(downButtons[0]!);

    expect(await screen.findByText(FEEDBACK_LABELS.manageCategoriesFailed)).toBeInTheDocument();
    expect((await categoryRepo.listOrdered()).map((c) => c.name)).toEqual(['Alpha', 'Beta']);

    fireEvent.click(screen.getByRole('button', { name: FEEDBACK_LABELS.retry }));

    await waitFor(async () => {
      expect((await categoryRepo.listOrdered()).map((c) => c.name)).toEqual(['Beta', 'Alpha']);
    });
    expect(screen.queryByText(FEEDBACK_LABELS.manageCategoriesFailed)).not.toBeInTheDocument();
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it('shows a retryable error toast when delete fails and retries even after dialog closes', async () => {
    const category = await categoryRepo.create('Temporária');
    const spy = vi.spyOn(categoryRepo, 'softDelete').mockRejectedValueOnce(new Error('tx failed'));

    const { rerender } = renderWithToast(
      <ManageCategoriesDialog open onClose={vi.fn()} categories={[category]} />,
    );

    fireEvent.click(screen.getByRole('button', { name: CATEGORY_LABELS.delete }));
    fireEvent.click(screen.getByRole('button', { name: CONFIRM_LABELS.confirm }));

    expect(await screen.findByText(FEEDBACK_LABELS.manageCategoriesFailed)).toBeInTheDocument();
    expect(screen.getByText(CONFIRM_LABELS.deleteCategory('Temporária'))).toBeInTheDocument();

    rerender(
      <ToastProvider>
        <div>Em outra tela</div>
      </ToastProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: FEEDBACK_LABELS.retry }));

    await waitFor(async () => {
      expect(await categoryRepo.listOrdered()).toEqual([]);
    });
    expect(screen.queryByText(FEEDBACK_LABELS.manageCategoriesFailed)).not.toBeInTheDocument();
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it('marks the active action button as busy without disabling it and ignores repeated clicks', async () => {
    let resolveCreate: (() => void) | null = null;
    const originalCreate = categoryRepo.create.bind(categoryRepo);
    const spy = vi.spyOn(categoryRepo, 'create').mockImplementation(
      () =>
        new Promise((resolve, reject) => {
          resolveCreate = () => {
            void originalCreate('Favoritos').then(resolve, reject);
          };
        }),
    );

    renderWithToast(<LiveDialogHarness />);
    await screen.findByRole('dialog', { name: CATEGORY_LABELS.dialogTitle });

    const input = screen.getByLabelText(CATEGORY_LABELS.newPlaceholder);
    const addButton = screen.getByRole('button', { name: CATEGORY_LABELS.add });
    fireEvent.change(input, { target: { value: 'Favoritos' } });
    fireEvent.click(addButton);

    expect(addButton).toHaveAttribute('aria-busy', 'true');
    expect(addButton).not.toBeDisabled();

    fireEvent.click(addButton);
    expect(spy).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveCreate?.();
    });

    expect(await screen.findByText('Favoritos')).toBeInTheDocument();
    expect(addButton).not.toHaveAttribute('aria-busy', 'true');
  });
});
