import type { ReactElement } from 'react';
import { NAV_LABELS } from '../../constants/labels';
import { PlaceholderPage } from './placeholder-page';

export function HistoryPage(): ReactElement {
  return (
    <PlaceholderPage
      title={NAV_LABELS.history}
      description="As leituras recentes vão aparecer aqui."
    />
  );
}
