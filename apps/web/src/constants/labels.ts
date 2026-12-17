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

export const LIBRARY_TAB_LABELS = {
  all: 'Todos',
  reading: 'Lendo',
  completed: 'Concluídos',
} as const;

/** Fixed tab names a category may not take (compared case- and accent-insensitively). */
export const RESERVED_TAB_NAMES: readonly string[] = [
  LIBRARY_TAB_LABELS.all,
  LIBRARY_TAB_LABELS.reading,
  KIND_LABELS.manga,
  KIND_LABELS.comic,
  KIND_LABELS.book,
  KIND_LABELS.document,
  LIBRARY_TAB_LABELS.completed,
];

export const DENSITY_LABELS = {
  comfortable: 'Confortável',
  compact: 'Compacta',
  list: 'Lista',
} as const;

export const SORT_LABELS = {
  title: 'Título (A–Z)',
  lastRead: 'Lidos recentemente',
  added: 'Adicionados recentemente',
} as const;

export const WORK_MENU_LABELS = {
  menu: 'Mais opções',
  open: 'Abrir',
  categories: 'Categorias…',
  markAllRead: 'Marcar tudo como lido',
  markAllUnread: 'Marcar tudo como não lido',
  markRead: 'Marcar como lido',
  markUnread: 'Marcar como não lido',
  delete: 'Excluir',
} as const;

export const LIBRARY_LABELS = {
  continueReading: 'Continuar lendo',
  play: 'Continuar',
  manageCategories: 'Gerenciar categorias',
  density: 'Densidade',
  sort: 'Ordenar',
  emptyTitle: 'Sua estante está vazia',
  emptyAction: 'Importar arquivos',
  noResults: 'Nenhuma obra encontrada',
  clearSearch: 'Limpar busca',
  unreadBadge: (count: number): string => (count === 1 ? '1 não lido' : `${count} não lidos`),
} as const;

export const CATEGORY_LABELS = {
  dialogTitle: 'Gerenciar categorias',
  workDialogTitle: 'Categorias',
  newPlaceholder: 'Nova categoria',
  add: 'Adicionar',
  rename: 'Renomear',
  save: 'Salvar',
  cancel: 'Cancelar',
  moveUp: 'Mover para cima',
  moveDown: 'Mover para baixo',
  delete: 'Excluir',
  empty: 'Nenhuma categoria criada.',
  errors: {
    empty: 'Digite um nome.',
    'too-long': 'Use no máximo 40 caracteres.',
    duplicate: 'Já existe uma categoria com esse nome.',
    reserved: 'Esse nome já é usado por uma aba fixa.',
  },
} as const;

export const CONFIRM_LABELS = {
  confirm: 'Excluir',
  cancel: 'Cancelar',
  deleteWork: (title: string): string =>
    `Excluir “${title}”? Os arquivos serão apagados deste aparelho.`,
  deleteCategory: (name: string): string =>
    `Excluir a categoria “${name}”? As obras continuam na biblioteca.`,
} as const;
