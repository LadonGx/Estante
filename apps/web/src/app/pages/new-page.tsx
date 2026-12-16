import type { ReactElement } from 'react';
import { NAV_LABELS } from '../../constants/labels';
import { PlaceholderPage } from './placeholder-page';

export function NewPage(): ReactElement {
  return (
    <PlaceholderPage
      title={NAV_LABELS.new}
      description="Os arquivos adicionados recentemente vão aparecer aqui."
    />
  );
}
