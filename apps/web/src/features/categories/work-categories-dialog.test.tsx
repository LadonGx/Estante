import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CATEGORY_LABELS } from '../../constants/labels';
import { resetDbForTests } from '../../data/db';
import { categoryRepo, workCategoryRepo, workRepo } from '../../data/repos';
import { workInput } from '../../data/repos/test-fixtures';
import { WorkCategoriesDialog } from './work-categories-dialog';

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

describe('WorkCategoriesDialog', () => {
  it('shows the empty message when there are no categories', () => {
    const onClose = vi.fn();
    render(
      <WorkCategoriesDialog
        open
        onClose={onClose}
        workId="work-1"
        workTitle="Crônicas de Teste"
        categories={[]}
        selectedIds={[]}
      />,
    );

    expect(screen.getByText('Crônicas de Teste')).toBeInTheDocument();
    expect(screen.getByText(CATEGORY_LABELS.empty)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: CATEGORY_LABELS.save })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: CATEGORY_LABELS.cancel }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('saves the checked categories to workCategoryRepo and calls onClose', async () => {
    const work = await workRepo.create(workInput({ title: 'Série de Aventura' }));
    const favorites = await categoryRepo.create('Favoritos');
    const sciFi = await categoryRepo.create('Ficção');
    const essays = await categoryRepo.create('Ensaios');
    await workCategoryRepo.setCategoriesForWork(work.id, [favorites.id]);

    const onClose = vi.fn();
    render(
      <WorkCategoriesDialog
        open
        onClose={onClose}
        workId={work.id}
        workTitle={work.title}
        categories={[favorites, sciFi, essays]}
        selectedIds={[favorites.id]}
      />,
    );

    const favoritesBox = screen.getByRole('checkbox', { name: 'Favoritos' });
    const sciFiBox = screen.getByRole('checkbox', { name: 'Ficção' });
    const essaysBox = screen.getByRole('checkbox', { name: 'Ensaios' });

    expect(favoritesBox).toBeChecked();
    expect(sciFiBox).not.toBeChecked();
    expect(essaysBox).not.toBeChecked();

    fireEvent.click(favoritesBox);
    fireEvent.click(sciFiBox);
    fireEvent.click(essaysBox);
    fireEvent.click(screen.getByRole('button', { name: CATEGORY_LABELS.save }));

    await waitFor(() => {
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    const links = await workCategoryRepo.listByWork(work.id);
    expect(links.map((link) => link.categoryId).sort()).toEqual([sciFi.id, essays.id].sort());
  });

  it('closes without writing when Cancelar is clicked', async () => {
    const work = await workRepo.create(workInput({ title: 'Caderno de Notas' }));
    const favorites = await categoryRepo.create('Favoritos');
    const sciFi = await categoryRepo.create('Ficção');
    await workCategoryRepo.setCategoriesForWork(work.id, [favorites.id]);

    const onClose = vi.fn();
    render(
      <WorkCategoriesDialog
        open
        onClose={onClose}
        workId={work.id}
        workTitle={work.title}
        categories={[favorites, sciFi]}
        selectedIds={[favorites.id]}
      />,
    );

    fireEvent.click(screen.getByRole('checkbox', { name: 'Favoritos' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Ficção' }));
    fireEvent.click(screen.getByRole('button', { name: CATEGORY_LABELS.cancel }));

    expect(onClose).toHaveBeenCalledTimes(1);

    const links = await workCategoryRepo.listByWork(work.id);
    expect(links.map((link) => link.categoryId)).toEqual([favorites.id]);
  });

  it('can remove a category and add it back across reopens without ConstraintError', async () => {
    const work = await workRepo.create(workInput({ title: 'Série Reativada' }));
    const favorites = await categoryRepo.create('Favoritos');
    await workCategoryRepo.setCategoriesForWork(work.id, [favorites.id]);

    const onClose = vi.fn();
    const { rerender } = render(
      <WorkCategoriesDialog
        open
        onClose={onClose}
        workId={work.id}
        workTitle={work.title}
        categories={[favorites]}
        selectedIds={[favorites.id]}
      />,
    );

    fireEvent.click(screen.getByRole('checkbox', { name: 'Favoritos' }));
    fireEvent.click(screen.getByRole('button', { name: CATEGORY_LABELS.save }));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(await workCategoryRepo.listByWork(work.id)).toEqual([]);

    // Close and reopen with updated selectedIds=[]
    rerender(
      <WorkCategoriesDialog
        open={false}
        onClose={onClose}
        workId={work.id}
        workTitle={work.title}
        categories={[favorites]}
        selectedIds={[]}
      />,
    );
    rerender(
      <WorkCategoriesDialog
        open
        onClose={onClose}
        workId={work.id}
        workTitle={work.title}
        categories={[favorites]}
        selectedIds={[]}
      />,
    );

    const box = screen.getByRole('checkbox', { name: 'Favoritos' });
    expect(box).not.toBeChecked();
    fireEvent.click(box);
    fireEvent.click(screen.getByRole('button', { name: CATEGORY_LABELS.save }));

    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(2));
    expect((await workCategoryRepo.listByWork(work.id)).map((link) => link.categoryId)).toEqual([
      favorites.id,
    ]);
  });
});
