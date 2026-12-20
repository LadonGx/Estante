import type { ReactElement } from 'react';
import type { ReaderEngineProps } from '../reader-route';

// Temporary stub: the visual reader replaces it in the next commits.
export function VisualReader({ session }: ReaderEngineProps): ReactElement {
  void session;
  return <div data-testid="visual-reader" />;
}
