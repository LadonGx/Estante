import {
  fileCountNoun,
  type AppSettings,
  type FileCountUnit,
  type ProgressBarPosition,
  type Work,
  type WorkKind,
} from '@estante/shared';
import type { LibraryKind } from '../app/routes';
import type { ReaderShortcut } from '../features/reader/shared/reader-shortcuts-dialog';
import type { ThemeName } from '../features/settings/theme';

export const APP_NAME = 'Estante';

/** Accessible name of the button that closes a sheet. */
export const CLOSE_LABEL = 'Fechar';

export const NAV_LABELS = {
  library: 'Biblioteca',
  new: 'Novos',
  history: 'Histórico',
  import: 'Importar',
  settings: 'Configurações',
} as const;

export const KIND_LABELS: Record<LibraryKind, string> = {
  manga: 'Mangás',
  comic: 'HQs',
  book: 'Livros',
  document: 'Documentos',
};

export const NAVIGATION_LABELS = {
  main: 'Principal',
  sidebar: 'Barra lateral',
  bottom: 'Navegação inferior',
} as const;

export const SEARCH_LABEL = 'Buscar na biblioteca';

/** The magnifier of the phone header and the button that closes the field. */
export const SEARCH_LABELS = {
  open: 'Buscar',
  close: 'Fechar',
} as const;
export const BACK_TO_LIBRARY = 'Voltar para a Biblioteca';

export const SETTINGS_LABELS = {
  theme: 'Tema',
  language: 'Idioma',
  languageHint:
    'Vale para gêneros, temas e sinopses buscados na internet. O que não houver neste idioma vem em inglês.',
  sidebarHint: 'Em telas largas, troca a barra do topo por uma lateral.',
  sidebarToggle: 'Barra lateral',
  showContinueReadingHint: 'Aparece no topo da Biblioteca.',
  organizeByFileName: 'Organizar pelo nome do arquivo',
  organizeByFileNameHint:
    'Tira o nome do grupo e junta capítulos da mesma série. Funciona sem internet.',
  protectFiles: 'Proteger os arquivos',
  protectFilesHint: 'Pede ao navegador para não apagar sua biblioteca quando faltar espaço.',
  protect: 'Proteger',
  used: (size: string): string => `${size} usados`,
  ofQuota: (size: string): string => `de ${size}`,
  /** "Para liberar espaço, remova obras na Biblioteca.", split so the last word can be a link. */
  freeSpaceBefore: 'Para liberar espaço, remova obras na ',
  freeSpaceLink: 'Biblioteca',
  freeSpaceAfter: '.',
} as const;

export const SETTINGS_THEME_LABELS: Record<ThemeName, string> = {
  matte: 'Dark Matte',
  oled: 'Preto OLED',
  light: 'Claro',
};

export const SETTINGS_LANGUAGE_LABELS: Record<AppSettings['metadataLanguage'], string> = {
  'pt-BR': 'Português (Brasil)',
  en: 'Inglês',
};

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
  markWorkRead: 'Marcar como lida',
  markWorkUnread: 'Marcar como não lida',
  workCategories: 'Categorias',
  fileDetails: 'Detalhes do arquivo',
  removeWork: 'Remover da biblioteca',
  menuOf: (title: string): string => `Mais opções de ${title}`,
} as const;

export const LIBRARY_LABELS = {
  continueReading: 'Continuar lendo',
  play: 'Continuar',
  manageCategories: 'Editar categorias',
  density: 'Densidade',
  sort: 'Ordenar',
  emptyTitle: 'Sua estante está vazia',
  clearSearch: 'Limpar busca',
  unreadBadge: (count: number): string => (count === 1 ? '1 não lido' : `${count} não lidos`),
  workCount: (count: number): string => (count === 1 ? '1 obra' : `${count} obras`),
  previousWorks: 'Anteriores',
  nextWorks: 'Próximas',
  viewOptions: 'Ordem e exibição',
  chooseFiles: 'Escolher arquivos',
  emptyDescriptionDrop:
    'Solte aqui seus quadrinhos, mangás e livros. Funciona com CBZ, CBR, EPUB e PDF, e tudo fica só neste aparelho.',
  emptyDescriptionPick:
    'Escolha seus quadrinhos, mangás e livros. Funciona com CBZ, CBR, EPUB e PDF, e tudo fica só neste aparelho.',
  noResultsFor: (term: string): string => `Nada com “${term}”`,
  noResultsHint: 'Confira a escrita ou busque por autor.',
  emptyTab: (name: string): string => `Nada em ${name}`,
  emptyCategoryHint: 'Adicione obras pelo menu de cada capa.',
  showAll: 'Ver todas as obras',
} as const;

/** The confirmation of "Remover da biblioteca" (spec 14). */
export const REMOVE_WORK_LABELS = {
  title: (name: string): string => `Remover ${name}?`,
  /** `unit` and `count` of the work's files: `fileCountUnit(files)` and `files.length`. */
  description: (unit: FileCountUnit, count: number, size: string): string =>
    count === 1
      ? `O ${fileCountNoun(unit, 1)} (${size}) será apagado deste aparelho. Não dá para desfazer.`
      : `Os ${count} ${fileCountNoun(unit, count)} (${size}) serão apagados deste aparelho. Não dá para desfazer.`,
  confirm: 'Remover',
  cancel: 'Cancelar',
} as const;

/** The kind given to comics that do not say what they are. */
export const COMIC_KIND_LABELS = {
  label: 'Quadrinhos sem tipo definido entram como',
  comic: 'HQ',
  manga: 'Mangá',
} as const;

export const CATEGORY_LABELS = {
  dialogTitle: 'Editar categorias',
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
  document: 'Documento',
};

export const WORK_STATUS_LABELS: Record<NonNullable<Work['status']>, string> = {
  ongoing: 'Em lançamento',
  completed: 'Finalizado',
  hiatus: 'Em hiato',
  cancelled: 'Cancelado',
};

export const WORK_LABELS = {
  back: 'Biblioteca',
  start: 'Começar a ler',
  continueShort: 'Continuar',
  reread: 'Ler novamente',
  readerSettings: 'Configurações de leitura',
  categories: 'Categorias',
  more: 'Mais opções',
  edit: 'Editar',
  deleteWork: 'Excluir obra',
  fileDetails: 'Detalhes do arquivo',
  searchMetadata: 'Buscar metadados',
  swapMetadata: 'Trocar metadados',
  noSynopsisTitle: 'Esta obra ainda não tem sinopse',
  noSynopsisHint: 'Busque pelo título no AniList e escolha a obra certa antes de confirmar.',
  fillByHand: 'Preencher à mão',
  altTitles: 'Outros títulos',
  themes: 'Temas',
  trackers: 'Trackers',
  opensInNewTab: '(abre em nova aba)',
  onYourShelf: 'Na sua estante',
  readCount: 'Lidos',
  readOf: (read: number, total: string): string => `${read} de ${total}`,
  size: 'Tamanho',
  addedAt: 'Adicionada em',
  metadataCredit: 'Dados do AniList',
  settingsTitle: 'Configurações',
  synopsis: 'Sinopse',
  showMore: 'Mostrar mais',
  showLess: 'Mostrar menos',
  genres: 'Gêneros',
  notFound: 'Obra não encontrada ou removida',
  removed: 'Obra removida',
  newWorkCreated: 'Nova obra criada',
  filesMoved: (title: string): string => `Arquivos movidos para “${title}”`,
  open: 'Abrir',
} as const;

export const TRACKER_NAMES = {
  anilist: 'AniList',
  mal: 'MyAnimeList',
} as const;

export const METADATA_LABELS = {
  title: 'Qual destas é a sua obra?',
  searchField: 'Título da obra',
  search: 'Buscar',
  results: 'Obras encontradas',
  searching: 'Buscando no AniList',
  comicNotice: 'O AniList quase não tem HQs ocidentais.',
  englishSynopsis: 'Sinopse em inglês',
  noSynopsis: 'Sem sinopse',
  swapCover: 'Trocar também a capa pela da fonte',
  apply: 'Usar estes dados',
  cancel: 'Cancelar',
  emptyTitle: 'Nenhuma obra com esse título',
  emptyHint: 'Tente o nome original ou um título mais curto. Você também pode preencher à mão.',
  searchAgain: 'Buscar de novo',
  fillByHand: 'Preencher à mão',
  failedTitle: 'A busca não respondeu',
  failedHint: 'Confira a conexão e tente de novo. Nada mudou na sua obra.',
  retry: 'Tentar de novo',
  rateLimited: (seconds: number): string => `Muitas buscas seguidas. Tente de novo em ${seconds} s`,
  rateLimitOver: 'Já dá para buscar de novo.',
  offline: 'Sem internet',
  applied: 'Dados aplicados',
  appliedWithoutCover: 'Dados aplicados. A capa não pôde ser trocada.',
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
  file: 'Arquivo',
  tabs: 'Capítulos e volumes',
  searchChapter: 'Capítulo nº',
  searchVolume: 'Volume nº',
  noNumber: (term: string): string => `Nada com o número ${term}`,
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
  percent: (value: number): string => `${value}%`,
  progressOf: (label: string): string => `Progresso de ${label}`,
  markRead: 'Marcar como lido',
  markUnread: 'Marcar como não lido',
  technicalDetails: 'Detalhes do arquivo',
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
  title: 'Detalhes do arquivo',
  fileName: 'Nome do arquivo',
  format: 'Formato',
  originalFormat: 'Importado como',
  size: 'Tamanho',
  pages: 'Páginas',
  importedAt: 'Importado em',
  converted: (from: string, to: string): string => `${from}, convertido para ${to}`,
  /** Accessible name of the pills, one per file. */
  files: 'Arquivos da obra',
} as const;

export const READER_SETTINGS_LABELS = {
  savedForThisWork: 'Salvo apenas para esta obra.',
  text: 'Texto',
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
  pageTheme: 'Tema da página',
  letterSize: 'Tamanho da letra',
  letterSizeValue: (n: number): string => `${n}%`,
  columnLetters: (n: number): string => `${n} letras`,
} as const;

/** Texts of the visual reader (feature 07). */
export const READER_LABELS = {
  notFound: 'Arquivo não encontrado ou removido',
  backToLibrary: BACK_TO_LIBRARY,
  backToWork: 'Voltar para a obra',
  pageAlt: (page: number, total: number): string => `Página ${page} de ${total}`,
  nextUp: (label: string): string => `Próximo: ${label}`,
  readNext: 'Ler próximo',
  finishedWork: 'Você terminou esta obra',
  previousFile: 'Arquivo anterior',
  nextFile: 'Próximo arquivo',
  filePosition: (position: number, count: number): string => `${position}/${count}`,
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

export const PROGRESS_BAR_LABELS = {
  title: 'Barra de progresso',
  positions: {
    left: 'Esquerda',
    top: 'Topo',
    right: 'Direita',
    bottom: 'Base',
    hidden: 'Oculta',
  } satisfies Record<ProgressBarPosition, string>,
  appHint: 'Vale para as obras em que você não escolheu outra posição.',
  workHint: 'Clique em um trecho para ir até a página.',
  workHintTouch: 'Toque em um trecho para ir até a página.',
} as const;

/** Texts of the shared reader controls (feature 17). */
export const READER_CONTROLS_LABELS = {
  tools: 'Ferramentas do leitor',
  chapters: 'Capítulos',
  volumes: 'Volumes',
  readingMode: 'Modo de leitura',
  /** Accessible name of the button: it says the mode in use. */
  readingModeCurrent: (mode: string): string => `Modo de leitura: ${mode}`,
  modeSingle: 'Página única',
  modeDouble: 'Página dupla',
  modeLongStrip: 'Rolagem',
  autoReadStart: 'Começar a leitura automática',
  autoReadStop: 'Parar a leitura automática',
  autoReadCountdown: (seconds: number): string => `Próxima em ${seconds} s`,
  fullscreen: 'Tela cheia',
  exitFullscreen: 'Sair da tela cheia',
  settings: 'Configurações',
  settingsTitle: 'Configurações do leitor',
  settingsSubtitle: 'Salvas só para esta obra.',
  shortcuts: 'Atalhos',
  shortcutsTitle: 'Atalhos de teclado',
  backToWork: 'Voltar para a obra',
  previousChapter: 'Capítulo anterior',
  nextChapter: 'Próximo capítulo',
  previousVolume: 'Volume anterior',
  nextVolume: 'Próximo volume',
  /** Second format of the top: "Cap. 12 · 5 de 5". */
  positionOf: (position: number, count: number): string => `${position} de ${count}`,
  openChapters: (current: string): string => `Abrir a lista. Atual: ${current}`,
  currentChapter: 'Lendo agora',
  pageBar: 'Página',
  pageOf: (page: number, total: number): string => `${page} de ${total}`,
  pageAnnouncement: (page: number, total: number): string => `Página ${page} de ${total}`,
  pageShort: (page: number, total: number): string => `Pág. ${page} de ${total}`,
  files: 'Arquivos',
  contents: 'Sumário',
  appearance: 'Aparência',
  appearanceIcon: 'Aa',
  previousEntry: 'Item anterior do sumário',
  nextEntry: 'Próximo item do sumário',
  previousPage: 'Página anterior',
  nextPage: 'Próxima página',
  /** Position in the contents, on the top: "Cap. 3". */
  entryLabel: (position: number): string => `Cap. ${position}`,
  entryTotal: (count: number): string => `/ ${count}`,
  /** Accessible name of the position. `null` before the first entry. */
  openContents: (current: { position: number; title: string } | null, count: number): string =>
    current === null
      ? `Abrir o sumário. ${count} ${count === 1 ? 'item' : 'itens'}`
      : `Abrir o sumário. Atual: ${current.position} de ${count}, ${current.title}`,
  currentEntry: 'Lendo agora',
  /** Where an entry of the contents starts. */
  entryStart: (percent: number): string => `${percent}%`,
  entryStartFull: (percent: number): string => `Começa em ${percent}% do livro`,
  bookBar: 'Progresso no livro',
  bookPercent: (percent: number): string => `${percent}%`,
  bookAnnouncement: (percent: number): string => `${percent}% do livro`,
} as const;

/** Shortcut cheat sheet of the shared reader controls (feature 17). */
export const READER_CONTROLS_SHORTCUTS: ReadonlyArray<{
  keys: readonly string[];
  action:
    | 'pages'
    | 'controls'
    | 'chapters'
    | 'fullscreen'
    | 'settings'
    | 'shortcuts'
    | 'back'
    | 'autoRead'
    | 'zoom';
  description: string;
}> = [
  { keys: ['←', '→'], action: 'pages', description: 'Próxima página e página anterior' },
  { keys: ['Espaço'], action: 'pages', description: 'Próxima página' },
  { keys: ['PageUp', 'PageDown'], action: 'pages', description: 'Página anterior e próxima' },
  { keys: ['Home', 'End'], action: 'pages', description: 'Primeira e última página' },
  {
    keys: ['P'],
    action: 'autoRead',
    description: 'Começar ou parar a leitura automática',
  },
  { keys: ['+', '−'], action: 'zoom', description: 'Aumentar e diminuir o zoom' },
  { keys: ['X'], action: 'controls', description: 'Mostrar ou esconder os controles' },
  { keys: ['C'], action: 'chapters', description: 'Capítulos' },
  { keys: ['F'], action: 'fullscreen', description: 'Tela cheia' },
  { keys: ['S'], action: 'settings', description: 'Configurações do leitor' },
  { keys: ['?'], action: 'shortcuts', description: 'Atalhos de teclado' },
  {
    keys: ['Esc'],
    action: 'back',
    description: 'Fechar o painel, voltar o zoom ou voltar para a obra',
  },
];

/** A row of a reader's cheat sheet; `action` marks the rows the reader may leave out. */
type ReaderShortcutRow = ReaderShortcut & {
  action?: 'pages' | 'contents' | 'files' | 'appearance';
};

/** What replaces the page keys of the visual reader in long strip, where ← and → do nothing. */
export const READER_STRIP_SHORTCUTS: ReadonlyArray<ReaderShortcutRow> = [
  { keys: ['Espaço', 'PageDown', '↓'], action: 'pages', description: 'Descer' },
  { keys: ['Shift + Espaço', 'PageUp', '↑'], action: 'pages', description: 'Subir' },
  { keys: ['Home', 'End'], action: 'pages', description: 'Primeira e última página' },
];

export const EPUB_READER_SHORTCUTS: ReadonlyArray<ReaderShortcutRow> = [
  { keys: ['←', '→'], action: 'pages', description: 'Virar a página, na direção do livro' },
  { keys: ['Espaço'], description: 'Próxima página' },
  { keys: ['Home', 'End'], description: 'Início e fim do livro' },
  { keys: ['X'], description: 'Mostrar ou esconder os controles' },
  { keys: ['T'], action: 'contents', description: 'Sumário' },
  { keys: ['C'], action: 'files', description: 'Arquivos' },
  { keys: ['S'], action: 'appearance', description: 'Aparência' },
  { keys: ['F'], description: 'Tela cheia' },
  { keys: ['?'], description: 'Atalhos de teclado' },
  { keys: ['Esc'], description: 'Fechar o painel ou voltar para a obra' },
];

export const PDF_READER_SHORTCUTS: ReadonlyArray<ReaderShortcutRow> = [
  { keys: ['PageUp', 'PageDown'], description: 'Página anterior e próxima' },
  { keys: ['Home', 'End'], description: 'Primeira e última página' },
  { keys: ['↑', '↓', 'Espaço'], description: 'Rolar o documento' },
  { keys: ['+', '−'], description: 'Aumentar e diminuir o zoom' },
  { keys: ['0'], description: 'Voltar para Ajustar à largura' },
  { keys: ['X'], description: 'Mostrar ou esconder os controles' },
  { keys: ['T'], action: 'contents', description: 'Sumário' },
  { keys: ['C'], action: 'files', description: 'Arquivos' },
  { keys: ['F'], description: 'Tela cheia' },
  { keys: ['?'], description: 'Atalhos de teclado' },
  { keys: ['Esc'], description: 'Fechar o painel ou voltar para a obra' },
];

/** Labels of the reader options panel (feature 17). */
export const READER_OPTIONS_LABELS = {
  groups: {
    display: 'Exibição',
    controls: 'Controles',
    autoReading: 'Leitura automática, começa no ▶ ou na tecla P',
    autoReadingTouch: 'Leitura automática, começa no ▶',
  },
  readingMode: 'Modo de leitura',
  modeSingle: 'Página única',
  modeDouble: 'Página dupla',
  modeLongStrip: 'Rolagem',
  doubleNeedsLandscape: 'Página dupla aparece com a tela deitada.',
  doubleOffset: 'Deslocar página dupla',
  doubleOffsetHint: 'Deixa a primeira página sozinha, para juntar os pares certos.',
  direction: 'Direção',
  directionAuto: 'Automática',
  directionLeft: 'Para a esquerda',
  directionRight: 'Para a direita',
  directionLeftShort: 'Esquerda',
  directionRightShort: 'Direita',
  imageSize: 'Tamanho da imagem',
  sizeScreen: 'Tela',
  sizeWidth: 'Largura',
  sizeOriginal: 'Original',
  zoom: 'Zoom',
  zoomValue: (zoom: number): string => `${zoom.toFixed(1).replace('.', ',')}×`,
  stretchSmall: 'Esticar imagens pequenas',
  stretchSmallHint: 'Preenche a tela mesmo com páginas em baixa resolução.',
  cropBorders: 'Cortar bordas',
  cropBordersHint: 'Remove as margens vazias em volta da página.',
  brightness: 'Brilho',
  percentValue: (n: number): string => `${n}%`,
  warmFilter: 'Filtro quente',
  warmFilterHint: 'Cores mais quentes para ler à noite.',
  grayscale: 'Escala de cinza',
  grayscaleHint: 'Mostra as páginas em preto e branco.',
  autoTurn: 'Virar a página a cada',
  autoStep: 'Avançar a cada',
  secondsValue: (n: number): string => `${n} s`,
  autoScroll: 'Rolagem automática',
  autoScrollContinuous: 'Contínua',
  autoScrollStep: 'Por passo',
  autoScrollSpeed: 'Velocidade',
  speedValue: (n: number): string => `${n} px/s`,
  stripWidth: 'Largura da coluna',
  stripWidthAuto: 'Automática',
  stripGap: 'Espaço entre páginas',
  gapValue: (n: number): string => `${n} px`,
  scrollStep: 'Passo de rolagem',
  scrollStepValue: (n: number): string => `${n}% da tela`,
  scrollStyle: 'Estilo de rolagem',
  scrollStyleSmooth: 'Suave',
  scrollStyleInstant: 'Instantâneo',
  swipeToTurn: 'Deslizar para virar',
  swipeToTurnHint: 'Arraste o dedo para o lado para mudar de página.',
  background: 'Fundo',
  backgroundDefault: 'Padrão',
  backgroundOled: 'OLED',
  backgroundWhite: 'Branco',
  restore: 'Restaurar padrões',
  done: 'Concluir',
  restored: 'Padrões restaurados',
} as const;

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
  zoomGroup: 'Zoom',
  zoomValue: (percent: number): string => `${percent}%`,
  zoomValueFull: (percent: number): string => `Zoom em ${percent}%. Voltar para Ajustar à largura`,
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
  goToLibrary: 'Ir para a Biblioteca',
  removed: 'Removido do histórico',
  next: (label: string): string => `Próximo: ${label}`,
  reread: 'Ler novamente',
  emptyTitle: 'Nenhuma leitura ainda',
  emptyDescription: 'O que você abrir aparece aqui, na página em que parou.',
  openWork: 'Abrir obra',
  removeItem: 'Remover do histórico',
  clear: 'Limpar histórico',
  clearShort: 'Limpar',
  clearTitle: 'Limpar todo o histórico?',
  clearDescription: 'A lista some, mas suas obras e a página em que você parou continuam salvas.',
  cleared: 'Histórico limpo',
  play: (title: string): string => `Continuar ${title}`,
} as const;

/** Texts of the "Novos" page (feature 10). */
export const NEW_LABELS = {
  empty: 'Nenhum arquivo importado ainda',
  importFiles: 'Importar arquivos',
  newWork: 'obra nova',
  openWork: 'Abrir obra',
  fileDetails: 'Detalhes do arquivo',
  play: (title: string, label: string): string => `Ler ${title}, ${label}`,
} as const;

/** Day headings and relative times shared by the History and "Novos" pages (feature 10). */
export const ACTIVITY_LABELS = {
  today: 'Hoje',
  yesterday: 'Ontem',
  capNote: (limit: number): string => `Mostrando os ${limit} mais recentes.`,
  now: 'Agora',
  minutes: (n: number): string => `Há ${n} min`,
  hours: (n: number): string => (n === 1 ? 'Há 1 hora' : `Há ${n} horas`),
  imported: (time: string): string =>
    `Importado ${time.charAt(0).toLocaleLowerCase('pt-BR')}${time.slice(1)}`,
} as const;

/** Where the reading stopped, in "Continuar lendo" and in Histórico (spec 14). */
export const POSITION_LABELS = {
  page: (current: number, total: number): string => `Pág. ${current} de ${total}`,
  percent: (n: number): string => `${n}% lido`,
  read: 'Lido',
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
  metadataLanguageFailed: 'Não deu para salvar o idioma',
  applyMetadataFailed: 'Não deu para aplicar os dados',
  sidebarFailed: 'Não deu para salvar a barra lateral',
  organizeByFileNameFailed: 'Não deu para salvar “Organizar pelo nome do arquivo”',
  themeFailed: 'Não deu para salvar o tema',
  persistFailed: 'Não deu para pedir a proteção do armazenamento',
  readerSettingsFailed: 'Não deu para salvar as configurações de leitura',
  progressBarFailed: 'Não deu para salvar a barra de progresso',
  progressFailed: 'Não deu para salvar a posição de leitura',
  hideFromHistoryFailed: 'Não deu para remover do histórico',
  clearHistoryFailed: 'Não deu para limpar o histórico',
  comicKindFailed: 'Não deu para salvar o tipo dos quadrinhos',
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
  noSpace: 'Importação parada por falta de espaço',
} as const;

/** The Importar page (spec 15). Error texts of a file stay in `features/import/messages.ts`. */
export const IMPORT_LABELS = {
  /** Shown over the whole window while files are dragged onto it. */
  dropToImport: 'Solte para importar',
  subtitle: 'Os arquivos ficam só neste aparelho e funcionam sem internet.',
  dropTitle: 'Solte seus arquivos aqui',
  /** Title of the drop area on phones, where nothing is dragged. */
  pickTitle: 'Escolha seus arquivos',
  acceptedFormats: 'Aceita CBZ, CBR, EPUB e PDF.',
  /** Only shown while "Organizar pelo nome do arquivo" is on. */
  namesFromFile: 'Série, volume e capítulo saem do nome do arquivo.',
  chooseFiles: 'Escolher arquivos',
  fileInput: 'Escolher arquivos para importar',
  queueTitle: 'Fila',
  readyCount: (ready: number, total: number): string =>
    `${ready} de ${total} ${total === 1 ? 'pronto' : 'prontos'}`,
  goToLibrary: 'Ir para a Biblioteca',
  outOfSpace: 'Parada por falta de espaço',
  resume: 'Continuar',
  viewWork: 'Ver obra',
  remove: 'Remover',
  /** Accessible names: the visible text of the button plus which item it acts on. */
  viewWorkOf: (name: string): string => `Ver obra de ${name}`,
  removeItem: (name: string): string => `Remover ${name} da fila`,
  progressOf: (name: string): string => `Progresso de ${name}`,
  percent: (value: number): string => `${value}%`,
  outcomes: {
    joined: 'Juntado à obra que você já tinha',
    new: 'Obra nova, ainda sem sinopse',
    'new-with-synopsis': 'Obra nova',
    duplicate: 'Já está na biblioteca, nada foi duplicado',
    restored: 'Arquivo recuperado, seu progresso continua igual',
  },
  states: {
    queued: 'Na fila',
    reading: 'Lendo',
    converting: 'Convertendo',
    extracting: 'Extraindo capa e dados',
    saving: 'Salvando',
    paused: 'Sem espaço',
    done: 'Concluído',
    duplicate: 'Já está na biblioteca',
    error: 'Erro',
  },
  noSpaceDialog: {
    title: 'Não cabe mais nada neste aparelho',
    /** `missing` is a formatted size, or `null` when the browser gives no usable estimate. */
    description: (missing: string | null): string =>
      missing === null
        ? 'Falta espaço para o próximo arquivo. A fila parou, e o que já entrou está salvo.'
        : `Faltam cerca de ${missing} para o próximo arquivo. A fila parou, e o que já entrou está salvo.`,
    cancel: 'Cancelar',
    viewStorage: 'Ver armazenamento',
  },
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
  metadata: 'Idioma e metadados',
  appearance: 'Aparência',
  reader: 'Leitor',
  storage: 'Armazenamento',
  showContinueReading: 'Mostrar “Continuar lendo”',
  storageUsed: 'Espaço usado pela Estante neste aparelho',
  usageBar: 'Espaço usado do total disponível',
  persisted: 'Armazenamento protegido',
  notPersisted: 'O navegador pode apagar os arquivos se faltar espaço',
  persistRefused: 'O navegador ainda não permitiu. Instalar o app costuma liberar.',
} as const;

/**
 * Stored metadata arrives in English. The screen translates it with fixed maps when the language
 * is `pt-BR`; names Brazilian readers use as they are stay as they are.
 */
const GENRE_LABELS_PT_BR = new Map<string, string>([
  ['action', 'Ação'],
  ['adventure', 'Aventura'],
  ['anthology', 'Antologia'],
  ['art book', 'Livro de arte'],
  ['biography', 'Biografia'],
  ['children', 'Infantil'],
  ['classic', 'Clássico'],
  ['comedy', 'Comédia'],
  ['cooking', 'Culinária'],
  ['crime', 'Crime'],
  ['drama', 'Drama'],
  ['ecchi', 'Ecchi'],
  ['educational', 'Educativo'],
  ['fantasy', 'Fantasia'],
  ['fiction', 'Ficção'],
  ['historical', 'Histórico'],
  ['historical fiction', 'Ficção histórica'],
  ['horror', 'Terror'],
  ['humor', 'Humor'],
  ['mahou shoujo', 'Mahou Shoujo'],
  ['martial arts', 'Artes marciais'],
  ['mature', 'Adulto'],
  ['mecha', 'Mecha'],
  ['music', 'Música'],
  ['mystery', 'Mistério'],
  ['non-fiction', 'Não ficção'],
  ['psychological', 'Psicológico'],
  ['romance', 'Romance'],
  ['sci-fi', 'Ficção científica'],
  ['science fiction', 'Ficção científica'],
  ['short stories', 'Contos'],
  ['slice of life', 'Cotidiano'],
  ['sports', 'Esportes'],
  ['superhero', 'Super-herói'],
  ['supernatural', 'Sobrenatural'],
  ['thriller', 'Suspense'],
  ['war', 'Guerra'],
  ['western', 'Faroeste'],
]);

const THEME_LABELS_PT_BR = new Map<string, string>([
  ['4-koma', '4-koma'],
  ['acting', 'Atuação'],
  ['adoption', 'Adoção'],
  ['ai', 'IA'],
  ['alchemy', 'Alquimia'],
  ['aliens', 'Alienígenas'],
  ['amnesia', 'Amnésia'],
  ['angels', 'Anjos'],
  ['animals', 'Animais'],
  ['anti-hero', 'Anti-herói'],
  ['archery', 'Arco e flecha'],
  ['assassins', 'Assassinos'],
  ['astronomy', 'Astronomia'],
  ['aviation', 'Aviação'],
  ['baking', 'Confeitaria'],
  ['band', 'Banda'],
  ['baseball', 'Beisebol'],
  ['basketball', 'Basquete'],
  ['battle royale', 'Battle Royale'],
  ['bicycling', 'Ciclismo'],
  ['biographical', 'Biográfico'],
  ['body horror', 'Terror corporal'],
  ['body swap', 'Troca de corpos'],
  ['bounty hunter', 'Caçador de recompensas'],
  ['boxing', 'Boxe'],
  ['bullying', 'Bullying'],
  ['butler', 'Mordomo'],
  ['calligraphy', 'Caligrafia'],
  ['card games', 'Jogos de cartas'],
  ['cats', 'Gatos'],
  ['chess', 'Xadrez'],
  ['chibi', 'Chibi'],
  ['circus', 'Circo'],
  ['clone', 'Clone'],
  ['coming of age', 'Amadurecimento'],
  ['cooking', 'Culinária'],
  ['cosplay', 'Cosplay'],
  ['crime', 'Crime'],
  ['crossdressing', 'Crossdressing'],
  ['cults', 'Cultos'],
  ['cyberpunk', 'Cyberpunk'],
  ['cyborg', 'Ciborgue'],
  ['dancing', 'Dança'],
  ['death game', 'Jogo da morte'],
  ['delinquents', 'Delinquentes'],
  ['demons', 'Demônios'],
  ['detective', 'Detetive'],
  ['dinosaurs', 'Dinossauros'],
  ['doctors', 'Médicos'],
  ['dogs', 'Cães'],
  ['dragons', 'Dragões'],
  ['dungeon', 'Masmorra'],
  ['dystopian', 'Distopia'],
  ['e-sports', 'E-sports'],
  ['elves', 'Elfos'],
  ['espionage', 'Espionagem'],
  ['fairy tale', 'Conto de fadas'],
  ['family', 'Família'],
  ['farming', 'Agricultura'],
  ['female protagonist', 'Protagonista feminina'],
  ['firefighters', 'Bombeiros'],
  ['fishing', 'Pesca'],
  ['food', 'Comida'],
  ['found family', 'Família escolhida'],
  ['gambling', 'Jogos de azar'],
  ['gangs', 'Gangues'],
  ['gender bender', 'Troca de gênero'],
  ['ghosts', 'Fantasmas'],
  ['gods', 'Deuses'],
  ['gore', 'Gore'],
  ['guns', 'Armas de fogo'],
  ['gyaru', 'Gyaru'],
  ['harem', 'Harém'],
  ['hikikomori', 'Hikikomori'],
  ['historical', 'Histórico'],
  ['hunting', 'Caça'],
  ['idol', 'Idol'],
  ['isekai', 'Isekai'],
  ['iyashikei', 'Iyashikei'],
  ['josei', 'Josei'],
  ['kemonomimi', 'Kemonomimi'],
  ['kuudere', 'Kuudere'],
  ['love triangle', 'Triângulo amoroso'],
  ['magic', 'Magia'],
  ['magical girl', 'Garota mágica'],
  ['maids', 'Empregadas'],
  ['male protagonist', 'Protagonista masculino'],
  ['martial arts', 'Artes marciais'],
  ['medical', 'Medicina'],
  ['medieval', 'Medieval'],
  ['mental illness', 'Doença mental'],
  ['mercenary', 'Mercenário'],
  ['military', 'Militar'],
  ['monsters', 'Monstros'],
  ['motorcycles', 'Motocicletas'],
  ['music', 'Música'],
  ['mythology', 'Mitologia'],
  ['nature', 'Natureza'],
  ['necromancy', 'Necromancia'],
  ['ninja', 'Ninja'],
  ['noir', 'Noir'],
  ['orphans', 'Órfãos'],
  ['otaku culture', 'Cultura otaku'],
  ['pandemic', 'Pandemia'],
  ['parody', 'Paródia'],
  ['philosophy', 'Filosofia'],
  ['photography', 'Fotografia'],
  ['pirates', 'Piratas'],
  ['police', 'Polícia'],
  ['politics', 'Política'],
  ['post-apocalyptic', 'Pós-apocalíptico'],
  ['pregnancy', 'Gravidez'],
  ['primarily adult cast', 'Elenco predominantemente adulto'],
  ['primarily child cast', 'Elenco predominantemente infantil'],
  ['primarily teen cast', 'Elenco predominantemente adolescente'],
  ['prison', 'Prisão'],
  ['racing', 'Corrida'],
  ['reincarnation', 'Reencarnação'],
  ['religion', 'Religião'],
  ['revenge', 'Vingança'],
  ['robots', 'Robôs'],
  ['rural', 'Zona rural'],
  ['samurai', 'Samurai'],
  ['school', 'Escola'],
  ['school club', 'Clube escolar'],
  ['sci-fi', 'Ficção científica'],
  ['science', 'Ciência'],
  ['seinen', 'Seinen'],
  ['sengoku period', 'Período Sengoku'],
  ['shapeshifting', 'Metamorfose'],
  ['shoujo', 'Shoujo'],
  ['shoujo ai', 'Shoujo Ai'],
  ['shounen', 'Shounen'],
  ['shounen ai', 'Shounen Ai'],
  ['siblings', 'Irmãos'],
  ['slavery', 'Escravidão'],
  ['space', 'Espaço'],
  ['sports', 'Esportes'],
  ['steampunk', 'Steampunk'],
  ['sumo', 'Sumô'],
  ['super power', 'Superpoderes'],
  ['superhero', 'Super-herói'],
  ['survival', 'Sobrevivência'],
  ['swordplay', 'Combate com espadas'],
  ['teacher', 'Professor'],
  ['tennis', 'Tênis'],
  ['time manipulation', 'Manipulação do tempo'],
  ['time skip', 'Salto temporal'],
  ['time travel', 'Viagem no tempo'],
  ['tragedy', 'Tragédia'],
  ['travel', 'Viagem'],
  ['twins', 'Gêmeos'],
  ['unrequited love', 'Amor não correspondido'],
  ['vampire', 'Vampiro'],
  ['video games', 'Videogames'],
  ['vikings', 'Vikings'],
  ['virtual world', 'Mundo virtual'],
  ['volleyball', 'Vôlei'],
  ['war', 'Guerra'],
  ['werewolf', 'Lobisomem'],
  ['witch', 'Bruxa'],
  ['wizards', 'Magos'],
  ['work', 'Trabalho'],
  ['writing', 'Escrita'],
  ['yandere', 'Yandere'],
  ['yuri', 'Yuri'],
  ['zombie', 'Zumbi'],
]);

function translateMetadataName(
  map: ReadonlyMap<string, string>,
  name: string,
  language: AppSettings['metadataLanguage'],
): string {
  if (language === 'en') return name;
  // `Map` lookup: a stored name like "constructor" must never hit `Object.prototype`.
  return map.get(name.trim().toLowerCase()) ?? name;
}

export function genreLabel(name: string, language: AppSettings['metadataLanguage']): string {
  return translateMetadataName(GENRE_LABELS_PT_BR, name, language);
}

export function themeLabel(name: string, language: AppSettings['metadataLanguage']): string {
  return translateMetadataName(THEME_LABELS_PT_BR, name, language);
}
