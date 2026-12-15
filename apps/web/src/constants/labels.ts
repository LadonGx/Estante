import type { LibraryKind } from '../app/routes';
import type { ThemeName } from '../features/settings/theme';

export const APP_NAME = 'Estante';

export const NAV_LABELS = {
  library: 'Biblioteca',
  read: 'Ler',
  new: 'Novos',
  history: 'Histórico',
  import: 'Importar',
  settings: 'Configurações',
} as const;

export const KIND_LABELS: Record<LibraryKind, string> = {
  manga: 'Mangás',
  comic: 'HQs',
  book: 'Livros',
  document: 'PDFs',
};

export const NAVIGATION_LABELS = {
  main: 'Principal',
  sidebar: 'Barra lateral',
  bottom: 'Navegação inferior',
} as const;

export const SEARCH_LABEL = 'Buscar na biblioteca…';
export const BACK_TO_LIBRARY = 'Voltar para a Biblioteca';

export const THEME_LABELS: Record<ThemeName, string> = {
  matte: 'Dark Matte',
  oled: 'OLED',
  light: 'Claro',
};

export const SETTINGS_LABELS = {
  theme: 'Tema',
  sidebar: 'Mostrar barra lateral',
  sidebarHint: 'Em telas largas, troca a barra superior por uma barra lateral.',
} as const;

export const NOT_FOUND_LABELS = {
  title: 'Página não encontrada',
  description: 'O endereço que você abriu não existe na Estante.',
  action: 'Ir para a Biblioteca',
} as const;
