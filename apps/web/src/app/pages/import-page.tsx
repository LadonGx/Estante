import type { ReactElement } from 'react';
import { NAV_LABELS } from '../../constants/labels';
import { PlaceholderPage } from './placeholder-page';

export function ImportPage(): ReactElement {
  return (
    <PlaceholderPage
      title={NAV_LABELS.import}
      description="Em breve você poderá importar arquivos CBZ, CBR, EPUB e PDF."
    />
  );
}
