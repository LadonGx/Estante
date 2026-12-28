import { useMatch, useNavigate } from 'react-router';
import type { ReactElement } from 'react';
import { NAV_LABELS } from '../constants/labels';
import { IconSettings } from '../ui';
import actionStyles from './action-button.module.css';
import { ROUTES } from './routes';

export function SettingsButton({ className }: { className?: string }): ReactElement {
  const navigate = useNavigate();
  const isActive = useMatch(ROUTES.settings) !== null;
  const classes = [actionStyles.actionButton, className].filter(Boolean).join(' ');

  return (
    <button
      type="button"
      className={classes}
      aria-label={NAV_LABELS.settings}
      title={NAV_LABELS.settings}
      aria-current={isActive ? 'page' : undefined}
      onClick={() => {
        void navigate(ROUTES.settings);
      }}
    >
      <IconSettings />
    </button>
  );
}
