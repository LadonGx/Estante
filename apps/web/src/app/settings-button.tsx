import { useMatch, useNavigate } from 'react-router';
import type { ReactElement } from 'react';
import { NAV_LABELS } from '../constants/labels';
import { IconButton, IconSettings } from '../ui';
import { ROUTES } from './routes';

export function SettingsButton({ className }: { className?: string }): ReactElement {
  const navigate = useNavigate();
  const isActive = useMatch(ROUTES.settings) !== null;

  return (
    <IconButton
      label={NAV_LABELS.settings}
      className={className}
      aria-current={isActive ? 'page' : undefined}
      onClick={() => {
        void navigate(ROUTES.settings);
      }}
    >
      <IconSettings />
    </IconButton>
  );
}
