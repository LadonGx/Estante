import { NAV_LABELS } from '../constants/labels';
import { ROUTES } from './routes';

export interface NavItem {
  id: 'library' | 'new' | 'history' | 'import';
  to: string;
  label: string;
}

export const LIBRARY_NAV_ITEM: NavItem = {
  id: 'library',
  to: ROUTES.library,
  label: NAV_LABELS.library,
};
export const NEW_NAV_ITEM: NavItem = { id: 'new', to: ROUTES.new, label: NAV_LABELS.new };
export const HISTORY_NAV_ITEM: NavItem = {
  id: 'history',
  to: ROUTES.history,
  label: NAV_LABELS.history,
};
export const IMPORT_NAV_ITEM: NavItem = {
  id: 'import',
  to: ROUTES.import,
  label: NAV_LABELS.import,
};

/** The three text destinations shown in the desktop top bar. */
export const TOP_BAR_NAV_ITEMS: NavItem[] = [LIBRARY_NAV_ITEM, NEW_NAV_ITEM, HISTORY_NAV_ITEM];

/** The four destinations shown in the mobile bottom navigation and top of the sidebar. */
export const BOTTOM_NAV_ITEMS: NavItem[] = [
  LIBRARY_NAV_ITEM,
  NEW_NAV_ITEM,
  HISTORY_NAV_ITEM,
  IMPORT_NAV_ITEM,
];
