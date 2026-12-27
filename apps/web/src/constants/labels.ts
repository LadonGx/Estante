import type { WorkKind } from '@estante/shared';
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

export const KIND_SINGULAR_LABELS: Record<WorkKind, string> = {
  manga: 'Mangá',
  comic: 'HQ',
  book: 'Livro',
  document: 'PDF',
};

export const WORK_LABELS = {
  start: 'Começar a ler',
  continue: (label: string): string => `Continuar · ${label}`,
  reread: 'Ler novamente',
  readerSettings: 'Configurações de leitura',
  categories: 'Categorias',
  more: 'Mais opções',
  edit: 'Editar',
  deleteWork: 'Excluir obra',
  done: 'Concluir',
  settingsTitle: 'Configurações',
  synopsis: 'Sinopse',
  showMore: 'Mostrar mais',
  showLess: 'Mostrar menos',
  details: 'Detalhes',
  type: 'Tipo',
  author: 'Autor',
  authors: 'Autores',
  year: 'Ano',
  genres: 'Gêneros',
  files: 'Arquivos',
  totalSize: 'Tamanho total',
  notFound: 'Obra não encontrada ou removida',
  removed: 'Obra removida',
  newWorkCreated: 'Nova obra criada',
  filesMoved: (title: string): string => `Arquivos movidos para “${title}”`,
  open: 'Abrir',
} as const;

export const EDIT_WORK_LABELS = {
  title: 'Editar obra',
  titleField: 'Título',
  kindField: 'Tipo',
  descriptionField: 'Sinopse',
  save: 'Salvar',
  cancel: 'Cancelar',
  titleRequired: 'Digite um título.',
} as const;

export const FILE_LIST_LABELS = {
  chapters: 'Capítulos',
  volumes: 'Volumes',
  files: 'Arquivos',
  filter: 'Filtrar arquivos',
  filterAll: 'Todos',
  filterUnread: 'Não lidos',
  sortAscending: 'Ordem crescente',
  sortDescending: 'Ordem decrescente',
  select: 'Selecionar',
  selectAll: 'Selecionar todos',
  cancel: 'Cancelar',
  allRead: 'Todos os arquivos foram lidos',
  read: 'Lido',
  unread: 'Não lido',
  page: (current: number, total: number): string => `Pág. ${current} / ${total}`,
  percent: (value: number): string => `${value}%`,
  progressOf: (label: string): string => `Progresso de ${label}`,
  more: 'Mais opções',
  markRead: 'Marcar como lido',
  markUnread: 'Marcar como não lido',
  technicalDetails: 'Detalhes técnicos',
  moveTo: 'Mover para obra…',
  split: 'Separar',
  deleteFile: 'Excluir arquivo',
  delete: 'Excluir',
  selected: (count: number): string => (count === 1 ? 'selecionado' : 'selecionados'),
  selectFile: (label: string): string => `Selecionar ${label}`,
  confirmDeleteFile: (label: string): string =>
    `Excluir “${label}”? O arquivo será apagado deste aparelho.`,
  confirmDeleteFiles: (count: number): string =>
    count === 1
      ? 'Excluir 1 arquivo? Ele será apagado deste aparelho.'
      : `Excluir ${count} arquivos? Eles serão apagados deste aparelho.`,
  moreFor: (label: string): string => `Mais opções de ${label}`,
} as const;

export const MOVE_LABELS = {
  title: 'Mover para obra',
  search: 'Buscar obra',
  empty: 'Nenhuma outra obra na biblioteca',
  noResults: 'Nenhuma obra encontrada',
  move: 'Mover',
  cancel: 'Cancelar',
} as const;

export const TECH_LABELS = {
  title: 'Detalhes técnicos',
  fileName: 'Nome do arquivo',
  format: 'Formato',
  originalFormat: 'Formato original',
  size: 'Tamanho',
  pages: 'Páginas',
  close: 'Fechar',
} as const;

export const READER_SETTINGS_LABELS = {
  savedForThisWork: 'Salvo apenas para esta obra.',
  layout: 'Layout',
  display: 'Exibição',
  text: 'Texto',
  readingMode: 'Modo de leitura',
  readingModeSingle: 'Página única',
  readingModeLongStrip: 'Rolagem contínua',
  direction: 'Direção de leitura',
  directionKindDefault: (resolved: 'RTL' | 'LTR'): string => `Padrão do tipo (${resolved})`,
  directionRtl: 'Direita → esquerda',
  directionLtr: 'Esquerda → direita',
  directionHint: 'Zonas de toque, teclado e gestos seguem esta direção.',
  imageSize: 'Tamanho da imagem',
  fitScreen: 'Ajustar à tela',
  fitWidth: 'Ajustar à largura',
  readerBackground: 'Fundo do leitor',
  backgroundDefault: 'Padrão',
  backgroundOled: 'Preto OLED',
  backgroundWhite: 'Branco',
  theme: 'Tema',
  themePaper: 'Papel',
  themeSepia: 'Sépia',
  themeDark: 'Escuro',
  themeOled: 'OLED',
  font: 'Fonte',
  fontSerif: 'Serifada',
  fontSans: 'Sem serifa',
  fontSize: 'Tamanho da fonte',
  fontSizeDecrease: 'Diminuir tamanho da fonte',
  fontSizeIncrease: 'Aumentar tamanho da fonte',
  columnWidth: 'Largura da coluna',
  columnWidthValue: (ch: number): string => `${ch} ch`,
  restoreDefaults: 'Restaurar padrões',
} as const;

/** Texts of the visual reader (feature 07). */
export const READER_LABELS = {
  notFound: 'Arquivo não encontrado ou removido',
  backToLibrary: BACK_TO_LIBRARY,
  backToWork: 'Voltar para a obra',
  epubUnavailable: 'O leitor de EPUB ainda não está disponível.',
  pdfUnavailable: 'O leitor de PDF ainda não está disponível.',
  pageAlt: (page: number, total: number): string => `Página ${page} de ${total}`,
  nextUp: (label: string): string => `Próximo: ${label}`,
  readNext: 'Ler próximo',
  finishedWork: 'Você terminou esta obra',
  previousFile: 'Arquivo anterior',
  nextFile: 'Próximo arquivo',
  filePosition: (position: number, count: number): string => `${position}/${count}`,
  pageSlider: 'Página',
  pagePosition: (page: number, total: number): string => `${page} / ${total}`,
  tools: 'Ferramentas do leitor',
  back: 'Voltar',
  files: 'Arquivos',
  fullscreen: 'Tela cheia',
  exitFullscreen: 'Sair da tela cheia',
  settings: 'Configurações',
  shortcuts: 'Atalhos',
  close: 'Fechar',
  done: 'Concluir',
  currentFile: 'Arquivo atual',
} as const;

/** Shortcut cheat sheet of the visual reader (feature 07). */
export const READER_SHORTCUTS: ReadonlyArray<{ keys: string; description: string }> = [
  { keys: '← / →', description: 'Página anterior / próxima (segue a direção de leitura)' },
  { keys: 'Espaço', description: 'Próxima página' },
  { keys: 'PageUp / PageDown', description: 'Página anterior / próxima' },
  { keys: 'Home / End', description: 'Primeira / última página' },
  { keys: '↑ / ↓', description: 'Rolar a página na rolagem contínua' },
  { keys: 'X', description: 'Mostrar ou ocultar os controles' },
  { keys: 'C', description: 'Arquivos' },
  { keys: 'S', description: 'Configurações' },
  { keys: 'F', description: 'Tela cheia' },
  { keys: '?', description: 'Atalhos' },
  { keys: 'Esc', description: 'Fechar o painel aberto ou voltar para a obra' },
];

/** Texts of the EPUB reader (feature 08). */
export const EPUB_LABELS = {
  toc: 'Sumário',
  appearance: 'Aparência',
  appearanceIcon: 'Aa',
  emptyToc: 'Este livro não possui sumário.',
  progress: 'Progresso no livro',
  progressChip: (chapter: string | null, percent: number): string =>
    chapter ? `${chapter} · ${percent}%` : `${percent}%`,
  externalLinkTitle: 'Abrir link externo?',
  openLink: 'Abrir',
  cancel: 'Cancelar',
  sectionUnavailable: 'Não foi possível exibir esta parte do livro.',
  book: 'Conteúdo do livro',
} as const;

/** Shortcut cheat sheet of the EPUB reader (feature 08). */
export const EPUB_SHORTCUTS: ReadonlyArray<{ keys: string; description: string }> = [
  { keys: '← / →', description: 'Página anterior / próxima (segue a direção do livro)' },
  { keys: 'Espaço', description: 'Próxima página' },
  { keys: 'Home / End', description: 'Início / fim do livro' },
  { keys: 'X', description: 'Mostrar ou ocultar os controles' },
  { keys: 'T', description: 'Sumário' },
  { keys: 'C', description: 'Arquivos' },
  { keys: 'S', description: 'Aparência' },
  { keys: 'F', description: 'Tela cheia' },
  { keys: '?', description: 'Atalhos' },
  { keys: 'Esc', description: 'Fechar o painel aberto ou voltar para a obra' },
];

/** Texts of the PDF reader (feature 09). */
export const PDF_LABELS = {
  document: 'Páginas do PDF',
  pageControls: 'Página e zoom',
  pageIndicator: (page: number, total: number): string =>
    `Página ${page} de ${total}. Editar página`,
  pageInput: 'Ir para a página',
  pageOf: (total: number): string => `/ ${total}`,
  zoomIn: 'Aumentar zoom',
  zoomOut: 'Diminuir zoom',
  fitWidth: 'Ajustar',
  fitWidthFull: 'Ajustar à largura',
  zoomPercent: (percent: number): string => `${percent} %`,
  zoomReset: (percent: number): string => `Zoom em ${percent} %. Voltar para Ajustar à largura`,
  outlineUnavailable: 'Destino indisponível',
} as const;

/** Shortcut cheat sheet of the PDF reader (feature 09). */
export const PDF_SHORTCUTS: ReadonlyArray<{ keys: string; description: string }> = [
  { keys: 'PageUp / PageDown', description: 'Página anterior / próxima' },
  { keys: 'Home / End', description: 'Primeira / última página' },
  { keys: '↑ / ↓ / Espaço', description: 'Rolar o documento' },
  { keys: '+ / −', description: 'Aumentar / diminuir o zoom' },
  { keys: '0', description: 'Ajustar à largura' },
  { keys: 'X', description: 'Mostrar ou ocultar os controles' },
  { keys: 'T', description: 'Sumário' },
  { keys: 'C', description: 'Arquivos' },
  { keys: 'F', description: 'Tela cheia' },
  { keys: '?', description: 'Atalhos' },
  { keys: 'Esc', description: 'Fechar o painel aberto ou voltar para a obra' },
];

/** Texts of the History page (feature 10). */
export const HISTORY_LABELS = {
  empty: 'Nenhuma leitura recente',
  goToLibrary: 'Ir para a Biblioteca',
  remove: (title: string): string => `Remover ${title} do histórico`,
  removed: 'Removido do histórico',
  next: (label: string): string => `Próximo: ${label}`,
  reread: 'Ler novamente',
} as const;

/** Texts of the "Novos" page (feature 10). */
export const NEW_LABELS = {
  empty: 'Nenhum arquivo importado ainda',
  importFiles: 'Importar arquivos',
} as const;

/** Day headings and relative times shared by the History and "Novos" pages (feature 10). */
export const ACTIVITY_LABELS = {
  today: 'Hoje',
  yesterday: 'Ontem',
  justNow: 'agora',
  minutesAgo: (n: number): string => `há ${n} min`,
  hoursAgo: (n: number): string => `há ${n} h`,
  yesterdayRelative: 'ontem',
  daysAgo: (n: number): string => `há ${n} dias`,
  capNote: (limit: number): string => `Mostrando os ${limit} mais recentes.`,
} as const;

export const PWA_LABELS = {
  updateAvailable: 'Nova versão disponível',
  update: 'Atualizar',
} as const;

/** Feedback of actions (spec 12). */
export const FEEDBACK_LABELS = {
  retry: 'Tentar de novo',
  undo: 'Desfazer',
  closeToast: 'Fechar aviso',
  noSpace: 'O aparelho está sem espaço. Libere espaço e tente de novo.',
  densityFailed: 'Não deu para salvar a densidade da grade',
  sortFailed: 'Não deu para salvar a ordenação',
  markFailed: 'Não deu para mudar a marcação de leitura',
  deleteWorkFailed: 'Não deu para excluir a obra',
  deleteFilesFailed: 'Não deu para excluir os arquivos',
  moveFilesFailed: 'Não deu para mover os arquivos',
  splitFilesFailed: 'Não deu para separar os arquivos',
  editWorkFailed: 'Não deu para salvar a obra',
  showContinueFailed: 'Não deu para salvar “Mostrar Continuar lendo”',
  sidebarFailed: 'Não deu para salvar a barra lateral',
  themeFailed: 'Não deu para salvar o tema',
  persistFailed: 'Não deu para pedir a proteção do armazenamento',
  readerSettingsFailed: 'Não deu para salvar as configurações de leitura',
  progressFailed: 'Não deu para salvar a posição de leitura',
  hideFromHistoryFailed: 'Não deu para remover do histórico',
  categoriesFailed: 'Não deu para salvar as categorias',
  undoFailed: 'Não deu para desfazer',
  loadWorksFailed: 'Não deu para carregar as obras',
  manageCategoriesFailed: 'Não deu para salvar a mudança na categoria',
  markedRead: (title: string): string => `${title}: marcação de lido salva`,
  markedUnread: (title: string): string => `${title}: marcação de não lido salva`,
  filesMarkedRead: (count: number): string =>
    count === 1 ? '1 arquivo marcado como lido' : `${count} arquivos marcados como lidos`,
  filesMarkedUnread: (count: number): string =>
    count === 1 ? '1 arquivo marcado como não lido' : `${count} arquivos marcados como não lidos`,
  categoriesSaved: 'Categorias salvas',
} as const;

/** Status of the skeleton screens (spec 12). */
export const LOADING_LABELS = {
  library: 'Carregando a Biblioteca',
  work: 'Carregando a obra',
  new: 'Carregando Novos',
  history: 'Carregando o Histórico',
  works: 'Carregando as obras',
  opening: (label: string): string => `Abrindo ${label}`,
  openingFile: 'Abrindo o arquivo',
  page: (page: number): string => `Carregando a página ${page}`,
} as const;

/** The import running while the user is elsewhere (spec 12). */
export const IMPORT_TOAST_LABELS = {
  running: (current: number, total: number): string =>
    total === 1 ? 'Importando 1 arquivo' : `Importando ${current} de ${total} arquivos`,
  runningHint: 'Você pode continuar usando o app.',
  viewQueue: 'Ver fila',
  done: (count: number): string =>
    count === 1 ? '1 arquivo importado' : `${count} arquivos importados`,
  failed: (count: number): string =>
    count === 1 ? '1 arquivo falhou' : `${count} arquivos falharam`,
  duplicates: (count: number): string =>
    count === 1
      ? '1 arquivo já estava na biblioteca'
      : `${count} arquivos já estavam na biblioteca`,
  cancelled: (count: number): string =>
    count === 1 ? '1 arquivo não foi importado' : `${count} arquivos não foram importados`,
} as const;

export const READER_ERROR_LABELS = {
  pageTitle: (page: number): string => `A página ${page} não abriu`,
  pageHint: 'As outras páginas continuam funcionando.',
  skipPage: 'Pular página',
  missingTitle: 'Este arquivo não está mais aqui',
  missingHint: 'O navegador pode ter apagado para liberar espaço. Seu progresso foi mantido.',
  reimport: 'Importar de novo',
  passwordTitle: 'Este documento tem senha',
  passwordHint:
    'A Estante ainda não abre arquivos protegidos. Salve uma cópia sem senha e importe.',
  corruptTitle: 'Não deu para ler este arquivo',
  corruptHint: 'Ele pode estar incompleto. Tente baixar ou exportar de novo.',
  backToWork: 'Voltar para a obra',
} as const;

export const REIMPORT_LABELS = {
  reading: (percent: number): string => `Lendo ${percent}%`,
  converting: 'Convertendo',
  saving: 'Salvando',
  differentFile: 'Este não é o mesmo arquivo',
  noSpace: 'Falta espaço neste aparelho. Libere espaço e tente de novo.',
  failed: 'Não deu para importar este arquivo.',
} as const;

export const APP_ERROR_LABELS = {
  title: 'Algo deu errado',
  reload: 'Recarregar',
} as const;

/** Full-screen messages shown while opening the database (spec 13). */
export const DATABASE_LABELS = {
  blockedTitle: 'Feche as outras abas da Estante',
  blockedDescription: 'Esta tela continua sozinha assim que as outras abas forem fechadas.',
  outdatedTitle: 'A Estante foi atualizada',
  outdatedDescription:
    'Uma versão mais nova foi aberta em outra aba. Recarregue para continuar usando a Estante.',
  outdatedAction: 'Recarregar',
  failedTitle: 'Não deu para abrir sua biblioteca',
  failedDescription: 'Algo impediu o acesso à biblioteca agora. Tente de novo em instantes.',
  failedAction: 'Tentar de novo',
} as const;

export const UNSUPPORTED_BROWSER_LABELS = {
  message:
    'Este navegador (ou a janela anônima) não permite guardar arquivos no aparelho. Use o Chrome, o Edge ou instale o app.',
} as const;

export const SETTINGS_SECTION_LABELS = {
  appearance: 'Aparência',
  library: 'Biblioteca',
  storage: 'Armazenamento',
  showContinueReading: 'Mostrar "Continuar lendo"',
  gridDensity: 'Densidade da grade',
  storageUsed: 'Espaço usado pela Estante neste aparelho',
  usageOf: (used: string, quota: string): string => `${used} de ${quota}`,
  usageBar: 'Espaço usado do total disponível',
  persisted: 'Armazenamento protegido',
  notPersisted: 'O navegador pode apagar os arquivos se faltar espaço',
  persist: 'Proteger armazenamento',
  persistRefused: 'O navegador ainda não permitiu. Instalar o app costuma liberar.',
} as const;
