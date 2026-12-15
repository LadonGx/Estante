import { KIND_LABELS, NAV_LABELS } from '../constants/labels';
import { ROUTES, libraryKindPath } from './routes';
import type { LibraryKind } from './routes';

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

/** The four destinations shown in the mobile bottom navigation. */
export const BOTTOM_NAV_ITEMS: NavItem[] = [
  LIBRARY_NAV_ITEM,
  NEW_NAV_ITEM,
  HISTORY_NAV_ITEM,
  IMPORT_NAV_ITEM,
];

export interface KindItem {
  kind: LibraryKind;
  label: string;
  to: string;
}

/** Entries of the `Ler ▾` filter, in display order. */
export const KIND_ITEMS: KindItem[] = (['manga', 'comic', 'book', 'document'] as const).map(
  (kind) => ({ kind, label: KIND_LABELS[kind], to: libraryKindPath(kind) }),
);
