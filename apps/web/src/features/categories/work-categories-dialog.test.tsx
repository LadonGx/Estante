import type { ReactElement } from 'react';
import {
  act,
  cleanup,
  configure,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CATEGORY_LABELS, FEEDBACK_LABELS } from '../../constants/labels';
import { resetDbForTests } from '../../data/db';
import { categoryRepo, workCategoryRepo, workRepo } from '../../data/repos';
import { workInput } from '../../data/repos/test-fixtures';
import { ToastProvider } from '../../ui';
import { WorkCategoriesDialog } from './work-categories-dialog';

// Real database writes: on a busy machine they outlast the default 1 s wait and 5 s test limit.
configure({ asyncUtilTimeout: 15_000 });
vi.setConfig({ testTimeout: 60_000 });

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

describe('WorkCategoriesDialog', () => {
  it('shows the empty message when there are no categories', () => {
    const onClose = vi.fn();
    renderWithToast(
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
    renderWithToast(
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
    renderWithToast(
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
    const { rerender } = renderWithToast(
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
      <ToastProvider>
        <WorkCategoriesDialog
          open={false}
          onClose={onClose}
          workId={work.id}
          workTitle={work.title}
          categories={[favorites]}
          selectedIds={[]}
        />
      </ToastProvider>,
    );
    rerender(
      <ToastProvider>
        <WorkCategoriesDialog
          open
          onClose={onClose}
          workId={work.id}
          workTitle={work.title}
          categories={[favorites]}
          selectedIds={[]}
        />
      </ToastProvider>,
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

  it('closes without writing or showing a toast when the selection did not change', async () => {
    const work = await workRepo.create(workInput({ title: 'Sem Mudanças' }));
    const favorites = await categoryRepo.create('Favoritos');
    const sciFi = await categoryRepo.create('Ficção');
    await workCategoryRepo.setCategoriesForWork(work.id, [favorites.id]);
    const spy = vi.spyOn(workCategoryRepo, 'setCategoriesForWork');
    const onClose = vi.fn();

    renderWithToast(
      <WorkCategoriesDialog
        open
        onClose={onClose}
        workId={work.id}
        workTitle={work.title}
        categories={[favorites, sciFi]}
        selectedIds={[favorites.id]}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: CATEGORY_LABELS.save }));

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(spy).not.toHaveBeenCalled();
    expect(screen.queryByText(FEEDBACK_LABELS.categoriesSaved)).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect((await workCategoryRepo.listByWork(work.id)).map((link) => link.categoryId)).toEqual([
      favorites.id,
    ]);
  });

  it('shows categoriesFailed with retry, stays usable, and retries the same selection', async () => {
    const work = await workRepo.create(workInput({ title: 'Falha ao Salvar' }));
    const favorites = await categoryRepo.create('Favoritos');
    const sciFi = await categoryRepo.create('Ficção');
    await workCategoryRepo.setCategoriesForWork(work.id, [favorites.id]);
    const spy = vi
      .spyOn(workCategoryRepo, 'setCategoriesForWork')
      .mockRejectedValueOnce(new Error('tx failed'));
    const onClose = vi.fn();

    renderWithToast(
      <WorkCategoriesDialog
        open
        onClose={onClose}
        workId={work.id}
        workTitle={work.title}
        categories={[favorites, sciFi]}
        selectedIds={[favorites.id]}
      />,
    );

    fireEvent.click(screen.getByRole('checkbox', { name: 'Ficção' }));
    fireEvent.click(screen.getByRole('button', { name: CATEGORY_LABELS.save }));

    expect(await screen.findByText(FEEDBACK_LABELS.categoriesFailed)).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();

    const saveButton = screen.getByRole('button', { name: CATEGORY_LABELS.save });
    // The toast comes from the `catch`, the button is freed by the `finally` and its own render.
    await waitFor(() => expect(saveButton).not.toHaveAttribute('aria-busy', 'true'));
    expect(saveButton).not.toBeDisabled();
    expect(screen.getByRole('checkbox', { name: 'Favoritos' })).not.toBeDisabled();
    expect((await workCategoryRepo.listByWork(work.id)).map((link) => link.categoryId)).toEqual([
      favorites.id,
    ]);

    fireEvent.click(screen.getByRole('button', { name: FEEDBACK_LABELS.retry }));

    expect(await screen.findByText(FEEDBACK_LABELS.categoriesSaved)).toBeInTheDocument();
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(screen.queryByText(FEEDBACK_LABELS.categoriesFailed)).not.toBeInTheDocument();
    expect(spy).toHaveBeenCalledTimes(2);
    expect(spy.mock.calls[1]?.[0]).toBe(work.id);
    expect(spy.mock.calls[1]?.[1]).toEqual([favorites.id, sciFi.id]);
    expect(
      (await workCategoryRepo.listByWork(work.id)).map((link) => link.categoryId).sort(),
    ).toEqual([favorites.id, sciFi.id].sort());
  });

  it('shows the no-space description for a quota failure', async () => {
    const work = await workRepo.create(workInput({ title: 'Sem Espaço' }));
    const favorites = await categoryRepo.create('Favoritos');
    const science = await categoryRepo.create('Ciência');
    const quotaError = Object.assign(new Error('wrapper'), {
      inner: Object.assign(new Error('quota'), { name: 'QuotaExceededError' }),
    });
    vi.spyOn(workCategoryRepo, 'setCategoriesForWork').mockRejectedValueOnce(quotaError);

    renderWithToast(
      <WorkCategoriesDialog
        open
        onClose={vi.fn()}
        workId={work.id}
        workTitle={work.title}
        categories={[favorites, science]}
        selectedIds={[favorites.id]}
      />,
    );

    fireEvent.click(screen.getByRole('checkbox', { name: 'Ciência' }));
    fireEvent.click(screen.getByRole('button', { name: CATEGORY_LABELS.save }));

    expect(await screen.findByText(FEEDBACK_LABELS.categoriesFailed)).toBeInTheDocument();
    expect(screen.getByText(FEEDBACK_LABELS.noSpace)).toBeInTheDocument();
  });

  it('shows categoriesSaved and undo restores the previous selection', async () => {
    const work = await workRepo.create(workInput({ title: 'Desfazer Categorias' }));
    const favorites = await categoryRepo.create('Favoritos');
    const sciFi = await categoryRepo.create('Ficção');
    await workCategoryRepo.setCategoriesForWork(work.id, [favorites.id]);
    const onClose = vi.fn();

    renderWithToast(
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
    fireEvent.click(screen.getByRole('button', { name: CATEGORY_LABELS.save }));

    expect(await screen.findByText(FEEDBACK_LABELS.categoriesSaved)).toBeInTheDocument();
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect((await workCategoryRepo.listByWork(work.id)).map((link) => link.categoryId)).toEqual([
      sciFi.id,
    ]);

    fireEvent.click(screen.getByRole('button', { name: FEEDBACK_LABELS.undo }));

    await waitFor(async () => {
      expect((await workCategoryRepo.listByWork(work.id)).map((link) => link.categoryId)).toEqual([
        favorites.id,
      ]);
    });
    expect(screen.queryByText(FEEDBACK_LABELS.categoriesSaved)).not.toBeInTheDocument();
  });

  it('undo leaves out categories deleted meanwhile', async () => {
    const work = await workRepo.create(workInput({ title: 'Categoria Apagada' }));
    const favorites = await categoryRepo.create('Favoritos');
    const essays = await categoryRepo.create('Ensaios');
    const sciFi = await categoryRepo.create('Ficção');
    await workCategoryRepo.setCategoriesForWork(work.id, [favorites.id, essays.id]);
    const onClose = vi.fn();

    renderWithToast(
      <WorkCategoriesDialog
        open
        onClose={onClose}
        workId={work.id}
        workTitle={work.title}
        categories={[favorites, essays, sciFi]}
        selectedIds={[favorites.id, essays.id]}
      />,
    );

    fireEvent.click(screen.getByRole('checkbox', { name: 'Favoritos' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Ensaios' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Ficção' }));
    fireEvent.click(screen.getByRole('button', { name: CATEGORY_LABELS.save }));
    expect(await screen.findByText(FEEDBACK_LABELS.categoriesSaved)).toBeInTheDocument();
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));

    await categoryRepo.softDelete(favorites.id);
    fireEvent.click(screen.getByRole('button', { name: FEEDBACK_LABELS.undo }));

    await waitFor(async () => {
      expect((await workCategoryRepo.listByWork(work.id)).map((link) => link.categoryId)).toEqual([
        essays.id,
      ]);
    });
  });

  it('undo is a no-op when the work was deleted meanwhile', async () => {
    const work = await workRepo.create(workInput({ title: 'Obra Apagada' }));
    const favorites = await categoryRepo.create('Favoritos');
    const sciFi = await categoryRepo.create('Ficção');
    await workCategoryRepo.setCategoriesForWork(work.id, [favorites.id]);
    const spy = vi.spyOn(workCategoryRepo, 'setCategoriesForWork');
    const onClose = vi.fn();

    renderWithToast(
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
    fireEvent.click(screen.getByRole('button', { name: CATEGORY_LABELS.save }));
    expect(await screen.findByText(FEEDBACK_LABELS.categoriesSaved)).toBeInTheDocument();
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));

    await workRepo.softDeleteWork(work.id);
    const getWork = vi.spyOn(workRepo, 'get');
    fireEvent.click(screen.getByRole('button', { name: FEEDBACK_LABELS.undo }));
    await waitFor(() => expect(getWork).toHaveBeenCalledWith(work.id));
    await act(async () => {
      await getWork.mock.results[0]?.value;
    });

    expect(spy).toHaveBeenCalledTimes(1);
    expect(await workCategoryRepo.listByWork(work.id)).toEqual([]);
  });

  it('shows undoFailed with retry when undo fails', async () => {
    const work = await workRepo.create(workInput({ title: 'Falha ao Desfazer' }));
    const favorites = await categoryRepo.create('Favoritos');
    const sciFi = await categoryRepo.create('Ficção');
    await workCategoryRepo.setCategoriesForWork(work.id, [favorites.id]);
    const spy = vi.spyOn(workCategoryRepo, 'setCategoriesForWork');
    const onClose = vi.fn();

    renderWithToast(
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
    fireEvent.click(screen.getByRole('button', { name: CATEGORY_LABELS.save }));
    expect(await screen.findByText(FEEDBACK_LABELS.categoriesSaved)).toBeInTheDocument();
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));

    spy.mockRejectedValueOnce(new Error('tx failed'));
    fireEvent.click(screen.getByRole('button', { name: FEEDBACK_LABELS.undo }));

    expect(await screen.findByText(FEEDBACK_LABELS.undoFailed)).toBeInTheDocument();
    expect((await workCategoryRepo.listByWork(work.id)).map((link) => link.categoryId)).toEqual([
      sciFi.id,
    ]);

    fireEvent.click(screen.getByRole('button', { name: FEEDBACK_LABELS.retry }));

    await waitFor(async () => {
      expect((await workCategoryRepo.listByWork(work.id)).map((link) => link.categoryId)).toEqual([
        favorites.id,
      ]);
    });
    expect(spy).toHaveBeenCalledTimes(3);
  });

  it('keeps retry and undo working after the dialog unmounts', async () => {
    const work = await workRepo.create(workInput({ title: 'Fora da Tela' }));
    const favorites = await categoryRepo.create('Favoritos');
    const sciFi = await categoryRepo.create('Ficção');
    await workCategoryRepo.setCategoriesForWork(work.id, [favorites.id]);
    const spy = vi
      .spyOn(workCategoryRepo, 'setCategoriesForWork')
      .mockRejectedValueOnce(new Error('tx failed'));
    const onClose = vi.fn();

    const { rerender } = renderWithToast(
      <WorkCategoriesDialog
        open
        onClose={onClose}
        workId={work.id}
        workTitle={work.title}
        categories={[favorites, sciFi]}
        selectedIds={[favorites.id]}
      />,
    );

    fireEvent.click(screen.getByRole('checkbox', { name: 'Ficção' }));
    fireEvent.click(screen.getByRole('button', { name: CATEGORY_LABELS.save }));
    expect(await screen.findByText(FEEDBACK_LABELS.categoriesFailed)).toBeInTheDocument();

    rerender(
      <ToastProvider>
        <div>Em outra tela</div>
      </ToastProvider>,
    );
    expect(screen.getByText('Em outra tela')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: FEEDBACK_LABELS.retry }));
    expect(await screen.findByText(FEEDBACK_LABELS.categoriesSaved)).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    expect(
      (await workCategoryRepo.listByWork(work.id)).map((link) => link.categoryId).sort(),
    ).toEqual([favorites.id, sciFi.id].sort());

    fireEvent.click(screen.getByRole('button', { name: FEEDBACK_LABELS.undo }));
    await waitFor(async () => {
      expect((await workCategoryRepo.listByWork(work.id)).map((link) => link.categoryId)).toEqual([
        favorites.id,
      ]);
    });
    expect(spy).toHaveBeenCalledTimes(3);
    expect(spy.mock.calls[1]?.[1]).toEqual([favorites.id, sciFi.id]);
    expect(spy.mock.calls[2]?.[1]).toEqual([favorites.id]);
  });
});
