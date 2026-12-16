import type { ReactElement } from 'react';
import { NAV_LABELS } from '../../constants/labels';
import { PlaceholderPage } from './placeholder-page';

export function LibraryPage(): ReactElement {
  return (
    <PlaceholderPage
      title={NAV_LABELS.library}
      description="Sua coleção de mangás, HQs, livros e PDFs vai aparecer aqui."
    />
  );
}
