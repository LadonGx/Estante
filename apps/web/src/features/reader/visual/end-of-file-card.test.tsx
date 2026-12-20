import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import type { WorkFile } from '@estante/shared';
import buttonStyles from '../../../ui/button.module.css';
import { EndOfFileCard } from './end-of-file-card';

const WORK_ID = '01950000-0000-7000-8000-000000000001';

function makeFile(overrides: Partial<WorkFile> = {}): WorkFile {
  return {
    id: 'file-next',
    workId: WORK_ID,
    fileName: 'series-v02.cbz',
    format: 'cbz',
    originalFormat: 'cbz',
    sizeBytes: 2048,
    sourceSha256: 'a'.repeat(64),
    sha256: 'a'.repeat(64),
    storageKey: 'files/series-v02.cbz',
    coverKey: null,
    label: 'Volume 2',
    title: null,
    number: null,
    volume: 2,
    sortIndex: 2,
    pageCount: 40,
    importedAt: '2026-01-01T00:00:00.000Z',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    deletedAt: null,
    ownerId: null,
    ...overrides,
  };
}

function renderCard(nextFile: WorkFile | null, autoFocus = false): ReturnType<typeof render> {
  return render(
    <MemoryRouter initialEntries={['/ler/file-current']}>
      <EndOfFileCard nextFile={nextFile} workId={WORK_ID} autoFocus={autoFocus} />
    </MemoryRouter>,
  );
}

describe('EndOfFileCard', () => {
  it('offers the next file and the way back to the work', () => {
    renderCard(makeFile());

    expect(screen.getByRole('heading', { name: 'Próximo: Volume 2' })).toBeInTheDocument();

    const nextLink = screen.getByRole('link', { name: 'Ler próximo' });
    expect(nextLink).toHaveAttribute('href', '/ler/file-next');
    expect(nextLink.className).toContain(buttonStyles.button);
    expect(nextLink.className).toContain(buttonStyles.primary);
    expect(nextLink.className).toContain(buttonStyles.md);

    const backLink = screen.getByRole('link', { name: 'Voltar para a obra' });
    expect(backLink).toHaveAttribute('href', `/obra/${WORK_ID}`);
    expect(backLink.className).toContain(buttonStyles.button);
    expect(backLink.className).toContain(buttonStyles.secondary);

    expect(screen.queryByText(/\.cbz/)).toBeNull();
    expect(screen.queryByText('Você terminou esta obra')).toBeNull();
  });

  it('celebrates the end of the work on the last file', () => {
    renderCard(null);

    expect(screen.getByRole('heading', { name: 'Você terminou esta obra' })).toBeInTheDocument();

    const backLink = screen.getByRole('link', { name: 'Voltar para a obra' });
    expect(backLink).toHaveAttribute('href', `/obra/${WORK_ID}`);
    expect(backLink.className).toContain(buttonStyles.button);
    expect(backLink.className).toContain(buttonStyles.primary);

    expect(screen.queryByRole('link', { name: 'Ler próximo' })).toBeNull();
  });

  it('focuses "Ler próximo" on mount when autoFocus is set', () => {
    renderCard(makeFile(), true);

    expect(screen.getByRole('link', { name: 'Ler próximo' })).toHaveFocus();
  });

  it('focuses "Voltar para a obra" on the last file when autoFocus is set', () => {
    renderCard(null, true);

    expect(screen.getByRole('link', { name: 'Voltar para a obra' })).toHaveFocus();
  });

  it('does not steal focus without autoFocus', () => {
    renderCard(makeFile(), false);

    expect(screen.getByRole('link', { name: 'Ler próximo' })).not.toHaveFocus();
  });
});
