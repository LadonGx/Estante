import { useEffect } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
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

function renderCard(
  nextFile: WorkFile | null,
  autoFocus = false,
  onLeave?: () => void,
): ReturnType<typeof render> {
  return render(
    <MemoryRouter initialEntries={['/ler/file-current']}>
      <EndOfFileCard nextFile={nextFile} workId={WORK_ID} autoFocus={autoFocus} onLeave={onLeave} />
    </MemoryRouter>,
  );
}

/** Renders the card beside a probe that records each navigation after it happens. */
function renderCardWithLocationLog(
  nextFile: WorkFile | null,
  events: string[],
): ReturnType<typeof render> {
  let path = '';
  function LocationProbe(): null {
    const location = useLocation();
    path = location.pathname;
    useEffect(() => {
      events.push(`nav:${location.pathname}`);
    }, [location.pathname]);
    return null;
  }
  return render(
    <MemoryRouter initialEntries={['/ler/file-current']}>
      <EndOfFileCard
        nextFile={nextFile}
        workId={WORK_ID}
        onLeave={() => events.push(`leave:${path}`)}
      />
      <LocationProbe />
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

  it('calls onLeave before navigating, on the click of each link', () => {
    const events: string[] = [];
    renderCardWithLocationLog(makeFile(), events);
    events.length = 0;

    fireEvent.click(screen.getByRole('link', { name: 'Ler próximo' }));
    expect(events).toEqual(['leave:/ler/file-current', 'nav:/ler/file-next']);

    events.length = 0;
    fireEvent.click(screen.getByRole('link', { name: 'Voltar para a obra' }));
    expect(events).toEqual(['leave:/ler/file-next', `nav:/obra/${WORK_ID}`]);
  });

  it('calls onLeave on the single link of the last file, also for a keyboard click', () => {
    const events: string[] = [];
    renderCardWithLocationLog(null, events);
    events.length = 0;

    fireEvent.click(screen.getByRole('link', { name: 'Voltar para a obra' }), { detail: 0 });
    expect(events).toEqual(['leave:/ler/file-current', `nav:/obra/${WORK_ID}`]);
  });

  it('does not require onLeave', () => {
    const onLeave = vi.fn();
    renderCard(makeFile(), false, onLeave);
    fireEvent.click(screen.getByRole('link', { name: 'Ler próximo' }));
    expect(onLeave).toHaveBeenCalledTimes(1);

    cleanup();
    renderCard(makeFile());
    expect(() => {
      fireEvent.click(screen.getByRole('link', { name: 'Ler próximo' }));
      fireEvent.click(screen.getByRole('link', { name: 'Voltar para a obra' }));
    }).not.toThrow();
  });
});
