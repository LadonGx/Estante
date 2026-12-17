import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CATEGORY_LABELS, CONFIRM_LABELS } from '../../constants/labels';
import { resetDbForTests } from '../../data/db';
import { categoryRepo, useLibrarySnapshot, workCategoryRepo, workRepo } from '../../data/repos';
import { workInput } from '../../data/repos/test-fixtures';
import { ManageCategoriesDialog } from './manage-categories-dialog';

const originalShowModal = HTMLDialogElement.prototype.showModal;
const originalClose = HTMLDialogElement.prototype.close;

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
    render(<LiveDialogHarness />);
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

    render(<LiveDialogHarness />);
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
    render(<ManageCategoriesDialog open onClose={vi.fn()} categories={[]} />);

    const input = screen.getByLabelText(CATEGORY_LABELS.newPlaceholder);
    fireEvent.change(input, { target: { value: 'Manga' } });
    fireEvent.click(screen.getByRole('button', { name: CATEGORY_LABELS.add }));

    expect(await screen.findByRole('alert')).toHaveTextContent(CATEGORY_LABELS.errors.duplicate);
  });

  it('renames inline with Enter and cancels inline edit with Escape without closing the dialog', async () => {
    await categoryRepo.create('Aventura');
    const onClose = vi.fn();

    render(<LiveDialogHarness onClose={onClose} />);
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

    render(<LiveDialogHarness />);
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

  it('reorders categories with ↑ / ↓ buttons and disables buttons at the ends', async () => {
    await categoryRepo.create('Alpha');
    await categoryRepo.create('Beta');
    await categoryRepo.create('Gamma');

    render(<LiveDialogHarness />);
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

    render(<LiveDialogHarness />);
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
});
